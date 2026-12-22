import { createApp } from "./app";

async function bootstrap() {
  const { app } = await createApp();
  const port = Number(process.env.PORT ?? 4400);
  app.listen(port, () => {
    console.log(`urbanflow server em http://localhost:${port}`);
  });
}

if (!process.env.VITEST) {
  bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
