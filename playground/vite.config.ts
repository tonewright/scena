import { createReadStream, existsSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const LOCAL = fileURLToPath(new URL("../local/", import.meta.url));

/** Serves `local/`, where a person keeps models that are not this repository's to share. */
function local(): Plugin {
  const models = () => readdirSync(LOCAL, { recursive: true, encoding: "utf8" }).map((name) => name.replaceAll("\\", "/")).filter((name) => /\.(glb|scna)$/i.test(name)).sort();
  return {
    name: "local-models",
    configureServer({ middlewares }) {
      mkdirSync(LOCAL, { recursive: true });
      middlewares.use("/local/", (request, reply) => {
        const name = decodeURIComponent((request.url ?? "/").split("?")[0]).slice(1);
        if (name === "") {
          reply.setHeader("content-type", "application/json");
          reply.end(JSON.stringify(models()));
        } else if (models().includes(name) && existsSync(LOCAL + name)) createReadStream(LOCAL + name).pipe(reply);
        else {
          reply.statusCode = 404;
          reply.end();
        }
      });
    },
  };
}

export default defineConfig({ plugins: [local()], server: { fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] } } });
