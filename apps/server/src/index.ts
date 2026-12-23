import { createServerApp } from './app.js';
import { buildNetworkInfo } from './network.js';

async function start(): Promise<void> {
  const serverContext = await createServerApp();
  const { app, config, close } = serverContext;

  await app.listen({ port: config.port, host: config.host });
  const network = await buildNetworkInfo(config);

  console.log('');
  console.log('=== Buzz Family Server ===');
  console.log(
    `Mode         : ${config.serveWebDist ? `Déploiement (web servi sur :${config.port})` : `Développement (web sur :${config.webPort})`}`,
  );
  console.log(`API / Health : http://127.0.0.1:${config.port}/api/health`);
  console.log(`TV           : ${network.tvUrl}`);
  console.log(`Play (QR)    : ${network.joinUrl}`);
  console.log(`Admin        : ${network.adminUrl}`);
  console.log(`TTS Storage  : ${config.ttsStorageDir}`);
  console.log('===========================');
  console.log('');

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[server] Arrêt propre (${signal})...`);
    await close();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

start().catch((error: unknown) => {
  console.error('[server] Échec au démarrage :', error);
  process.exit(1);
});
