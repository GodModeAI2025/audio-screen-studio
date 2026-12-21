// Build the portable browser application. No service or runtime dependencies.
import {readFileSync, writeFileSync} from "node:fs";
const path = name => new URL("../"+name,import.meta.url);
const file = name => readFileSync(path(name),"utf8");
const doc = file("src/index.in.html").replace(/@@\{([a-zA-Z/.-]+)\}/g, (_,name)=>{
  const source=file(name).trimEnd();
  if(/<\/script\b/i.test(source) && !name.endsWith(".html"))throw Error("Ungültiger Abschnitt "+name);
  return source;
});
if(process.argv.includes("--check")) {
  if(file("index.html")!==doc)throw Error("Mit node tools/build.mjs neu bauen");
} else writeFileSync(path("index.html"),doc);
