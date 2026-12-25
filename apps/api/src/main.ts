import { createApp } from './app';
import { Config } from './config';

async function main() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(app.get(Config).port, process.env.BIND_HOST ?? (process.env.VERCEL === '1' ? '0.0.0.0' : '127.0.0.1'));
}

void main();
