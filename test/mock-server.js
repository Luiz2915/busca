// Servidor local com as fontes externas simuladas (para desenvolvimento da interface e testes manuais sem rede).
// Uso: node test/mock-server.js   →   http://localhost:3100  (Google com chave "test-google-key")
import { installMockFetch } from './helpers/mock-fetch.js';

process.env.DATA_DIR ||= 'data-mock';
process.env.PORT ||= '3100';
installMockFetch();
const { createApp } = await import('../src/server.js');
const { config } = await import('../src/config.js');
const server = await createApp();
server.listen(config.port, () => console.log(`[mock] http://localhost:${config.port}`));
