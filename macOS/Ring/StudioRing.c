#include "StudioRing.h"
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <limits.h>

_Static_assert(ATOMIC_LLONG_LOCK_FREE == 2 && ATOMIC_BOOL_LOCK_FREE == 2, "Audio thread requires lock-free atomics");
struct ASRing {
    atomic_ullong head, tail, dropped;
    atomic_bool muted;
    uint32_t size;
    int64_t next;
    float samples[];
};
ASRing *asCreate(uint32_t capacity) {
    if (!capacity || (capacity & (capacity - 1))) return NULL;
    ASRing *r = calloc(1, sizeof(*r) + sizeof(float) * capacity);
    if (r) {
        atomic_init(&r->head, 0);
        atomic_init(&r->tail, 0);
        atomic_init(&r->dropped, 0);
        atomic_init(&r->muted, false);
        r->size = capacity;
        r->next = INT64_MIN;
    }
    return r;
}
void asDestroy(ASRing *r) { free(r); }
void asMute(ASRing *r, bool muted) { atomic_store_explicit(&r->muted, muted, memory_order_release); }
uint64_t asDropped(ASRing *r) { return atomic_load_explicit(&r->dropped, memory_order_acquire); }
uint32_t asPush(ASRing *r, const float *samples, uint32_t count, int64_t sampleTime) {
    if (sampleTime != INT64_MIN && r->next != INT64_MIN && sampleTime > r->next)
        atomic_fetch_add_explicit(&r->dropped, (uint64_t)(sampleTime - r->next), memory_order_relaxed);
    r->next = sampleTime == INT64_MIN ? INT64_MIN : sampleTime + count;
    const uint64_t head=atomic_load_explicit(&r->head,memory_order_relaxed);
    const uint64_t tail=atomic_load_explicit(&r->tail,memory_order_acquire);
    const uint32_t space=r->size-(uint32_t)(head-tail);
    const uint32_t n=count>space?space:count, start=(uint32_t)head & (r->size-1);
    const uint32_t first=n>r->size-start ? r->size-start : n;
    if (atomic_load_explicit(&r->muted,memory_order_acquire)) {
        memset(r->samples+start,0,first*sizeof(float));
        memset(r->samples,0,(n-first)*sizeof(float));
    } else {
        memcpy(r->samples+start,samples,first*sizeof(float));
        memcpy(r->samples,samples+first,(n-first)*sizeof(float));
    }
    if(n<count)atomic_fetch_add_explicit(&r->dropped,count-n,memory_order_relaxed);
    atomic_store_explicit(&r->head,head+n,memory_order_release);
    return n;
}
// Snapshot from the single consumer at a take, mute or device boundary.
uint32_t asBuffered(ASRing *r) {
    const uint64_t tail=atomic_load_explicit(&r->tail,memory_order_relaxed);
    return (uint32_t)(atomic_load_explicit(&r->head,memory_order_acquire)-tail);
}
uint32_t asPop(ASRing *r, float *to, uint32_t capacity) {
    const uint64_t tail=atomic_load_explicit(&r->tail,memory_order_relaxed);
    const uint32_t available=(uint32_t)(atomic_load_explicit(&r->head,memory_order_acquire)-tail);
    const uint32_t n=available>capacity?capacity:available, start=(uint32_t)tail & (r->size-1);
    const uint32_t first=n>r->size-start ? r->size-start:n;
    memcpy(to,r->samples+start,first*sizeof(float));
    memcpy(to+first,r->samples,(n-first)*sizeof(float));
    atomic_store_explicit(&r->tail,tail+n,memory_order_release);
    return n;
}
