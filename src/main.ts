import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { RequestMethod } from '@nestjs/common';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppModule } from './app.module';

const execFileAsync = promisify(execFile);

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  app.enableCors();
  app.useStaticAssets(join(__dirname, '..', 'public'));
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'terminal/execute', method: RequestMethod.POST }],
  });
  await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
  const port = Number(process.env.PORT ?? 3000);
  console.log(`[SERVER] Linux Open Day server listening on http://0.0.0.0:${port}`);
  try {
    const sockets = await execFileAsync('ss', ['-tulnp'], { timeout: 800 });
    console.log(`[NETWORK] ss -tulnp\n${sockets.stdout.trim()}`);
  } catch {
    console.log('[NETWORK] ss is unavailable. Use: netstat -tulnp');
  }
  console.log('[SERVER] Open the displayed WSL URL from Windows or connect phones to the same network.');
}

void bootstrap();
