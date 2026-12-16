import "dotenv/config";
import { buildApp } from "./app";

const port = Number(process.env.BACKEND_PORT || 4000);

buildApp().then((app) => {
  app.listen({ port, host: "0.0.0.0" }).catch((error) => {
    app.log.error(error);
    process.exit(1);
  });
});
