import './env.js';

import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ROOT_DIR } from './env.js';
import { api } from './routes/api.js';
import * as ai from './ai.js';
import * as scheduler from './scheduler.js';

const app = express();
const PORT = Number(process.env.PORT) || 8787;
const CLIENT_DIR = path.join(ROOT_DIR, 'dist', 'client');

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use('/api', api);

// 生产构建产物：dist/client
app.use(express.static(CLIENT_DIR, { maxAge: 0 }));

// SPA 路由回退（Express 5 不再支持 '*' 通配符，用中间件兜底）
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) {
    next();
    return;
  }
  res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[HOTPULSE] 未捕获错误：', err);
  res.status(500).json({ error: '服务内部错误' });
});

app.listen(PORT, () => {
  console.log('──────────────────────────────────────────────');
  console.log('  HOTPULSE · AI 热点雷达');
  console.log(`  面板地址   http://localhost:${PORT}`);
  console.log(`  AI 引擎    ${ai.enabled() ? ai.model() : '未配置 Key（已降级为字面匹配）'}`);
  console.log('──────────────────────────────────────────────');
  scheduler.start();
});
