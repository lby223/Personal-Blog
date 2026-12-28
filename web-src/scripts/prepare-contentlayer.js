#!/usr/bin/env node
/**
 * postinstall 钩子：npm install 之后需要做的准备动作
 *  1. 复制 cubism 运行时资源（原 postinstall 行为）
 *  2. 如果仓库里没有 contentlayer 生成产物，则立即生成一次，
 *     保证 `next build` 能拿到 .contentlayer/generated 里的类型与数据。
 *     （产物已存在时跳过，避免重复生成）
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function step(name, fn) {
  try {
    fn();
  } catch (error) {
    console.warn(`[prepare-contentlayer] ${name} 失败（已忽略）: ${error && error.message ? error.message : error}`);
  }
}

step('copy-cubism-core', () => {
  require('./copy-cubism-core.js');
});

step('build-contentlayer', () => {
  const generated = path.join(process.cwd(), '.contentlayer', 'generated', 'index.mjs');
  if (fs.existsSync(generated)) {
    console.log('[prepare-contentlayer] .contentlayer/generated 已存在，跳过生成');
    return;
  }
  console.log('[prepare-contentlayer] 生成 contentlayer 产物…');
  execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules', 'contentlayer', 'bin', 'cli.cjs'), 'build'], {
    stdio: 'inherit',
    env: process.env,
  });
});
