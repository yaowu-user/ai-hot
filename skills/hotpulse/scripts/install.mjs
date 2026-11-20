#!/usr/bin/env node
/**
 * 可选安装器：把 skills/hotpulse 链接或复制到各 AI 工具的技能目录。
 * 默认只打印计划，不写磁盘；确认后加 --apply。
 * 默认复制整份技能（兼容不跟随符号链接的加载器）；加 --link 改为目录链接。
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = resolve(HERE, '..');

/** 从技能目录向上找真正的 HOTPULSE 项目根，避免技能被安装到别处后算错路径 */
async function detectProjectRoot() {
  let dir = SKILL_DIR;
  for (let i = 0; i < 6; i += 1) {
    dir = dirname(dir);
    try {
      const pkg = JSON.parse(await fs.readFile(join(dir, 'package.json'), 'utf8'));
      if (pkg && (pkg.name === 'hotpulse' || pkg.scripts?.dev)) return dir;
    } catch {
      // 继续向上找
    }
  }
  return null;
}

const argv = process.argv.slice(2);
const flags = Object.create(null);
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (!arg.startsWith('--')) continue;
  const key = arg.slice(2);
  const next = argv[i + 1];
  if (next === undefined || next.startsWith('--')) {
    flags[key] = true;
  } else {
    flags[key] = next;
    i += 1;
  }
}

const name = 'hotpulse';

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function exists(path) {
  try {
    await fs.lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const projectRoot = await detectProjectRoot();
  const targets = {
    ...(projectRoot
      ? {
          'project-trae': join(projectRoot, '.trae', 'skills', name),
          'project-claude': join(projectRoot, '.claude', 'skills', name)
        }
      : {}),
    'global-trae-cn': join(os.homedir(), '.trae-cn', 'skills', name),
    'global-trae': join(os.homedir(), '.trae', 'skills', name),
    'global-claude': join(os.homedir(), '.claude', 'skills', name)
  };

  const target = String(flags.target || '');
  const custom = flagValue('dest');
  const dest = custom ? resolve(process.cwd(), custom) : targets[target];

  if (!target && !custom) {
    print({
      ok: true,
      apply: false,
      source: SKILL_DIR,
      projectRoot: projectRoot || '未检测到项目根目录（可用 --dest 指定目标）',
      targets: Object.fromEntries(
        Object.entries(targets).map(([key, value]) => [
          key,
          key.startsWith('project-') && projectRoot ? relative(projectRoot, value) : value
        ])
      ),
      usage: projectRoot
        ? 'node <skill-dir>/scripts/install.mjs --target project-trae --apply'
        : 'node <skill-dir>/scripts/install.mjs --target global-trae-cn --apply',
      note: '默认不写入；加 --apply 执行。默认复制，加 --link 创建目录链接；复制后可加 --force 覆盖旧副本'
    });
    return;
  }

  if (!dest) {
    print({ ok: false, error: `未知目标：${target}`, hints: [`可选：${Object.keys(targets).join(', ')}`] });
    process.exitCode = 1;
    return;
  }
  if (resolve(dest) === SKILL_DIR) {
    print({ ok: false, error: '目标目录不能是技能源目录本身' });
    process.exitCode = 1;
    return;
  }

  const mode = flags.link ? 'link' : 'copy';
  const apply = Boolean(flags.apply);

  if (!apply) {
    print({ ok: true, apply: false, from: SKILL_DIR, to: dest, mode });
    return;
  }

  if (await exists(dest)) {
    if (!flags.force) {
      print({
        ok: false,
        error: `目标已存在：${dest}`,
        hints: ['确认要覆盖时加 --force；或先手动删除该目录']
      });
      process.exitCode = 1;
      return;
    }
    await fs.rm(dest, { recursive: true, force: true });
  }

  await fs.mkdir(dirname(dest), { recursive: true });

  if (mode === 'copy') {
    await fs.cp(SKILL_DIR, dest, { recursive: true });
  } else {
    try {
      const type = process.platform === 'win32' ? 'junction' : 'dir';
      await fs.symlink(SKILL_DIR, dest, type);
    } catch (e) {
      print({
        ok: false,
        error: `创建链接失败：${e.message}`,
        hints: ['可改用默认的复制模式，或开启开发者模式后重试']
      });
      process.exitCode = 1;
      return;
    }
  }

  print({ ok: true, apply: true, from: SKILL_DIR, to: dest, mode });
}

function flagValue(name) {
  const value = flags[name];
  return typeof value === 'string' ? value : '';
}

main().catch((e) => {
  print({ ok: false, error: e.message || String(e) });
  process.exitCode = 1;
});
