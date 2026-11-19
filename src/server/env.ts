import path from 'node:path';

/** 项目根目录：src/server 或 dist/server 均向上两级 */
export const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

// Node 20.12+ 内置 .env 读取，无需 dotenv
try {
  process.loadEnvFile(path.join(ROOT_DIR, '.env'));
} catch {
  // 没有 .env 时使用系统环境变量
}
