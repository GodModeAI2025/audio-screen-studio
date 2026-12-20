#ifndef STUDIO_RING_H
#define STUDIO_RING_H
#include <stdint.h>
#include <stdbool.h>

// One capture callback and one consumer per ring. Capacity must be a power of two.
typedef struct ASRing ASRing;
ASRing *asCreate(uint32_t capacity);
void asDestroy(ASRing *ring);
void asMute(ASRing *ring, bool muted);
uint32_t asPush(ASRing *ring, const float *samples, uint32_t count, int64_t sampleTime);
uint32_t asPop(ASRing *ring, float *to, uint32_t capacity);
uint32_t asBuffered(ASRing *ring);
uint64_t asDropped(ASRing *ring);
#endif
