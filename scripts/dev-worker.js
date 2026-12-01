// Local development of a Worker: `npm run dev:stacks` runs this with the worker's directory name.
// - rebuilds the browser bundles into dist/ on every change (webpack watch), which the worker's dev environment
//   serves as static assets, so the page's script tag can point at the local build instead of production
// - runs `wrangler dev` for the worker with its `dev` environment (see the worker's wrangler.toml)
const { spawn } = require('child_process');
const path = require('path');
const webpack = require('webpack');
const webpackConfig = require('../webpack.config.js');

const worker = process.argv[2];
if (!worker) {
  process.stderr.write('Usage: node scripts/dev-worker.js <worker directory under src/js>\n');
  process.exit(1);
}

const config = { ...webpackConfig('production'), mode: 'development', devtool: false };
const watching = webpack(config).watch({}, (error, stats) => {
  if (error || stats.hasErrors()) {
    process.stderr.write(`${error ? error.stack : stats.toString({ all: false, errors: true, colors: true })}\n`);
  } else {
    process.stdout.write(`[webpack] Rebuilt bundles in dist/ (${stats.endTime - stats.startTime} ms)\n`);
  }
});

const wrangler = spawn(
  path.resolve(__dirname, '../node_modules/.bin/wrangler'),
  ['dev', '--config', `src/js/${worker}/wrangler.toml`, '--env', 'dev', '--local', '--port', '8787'],
  { stdio: 'inherit', cwd: path.resolve(__dirname, '..') },
);

const stop = (code) => {
  wrangler.kill();
  watching.close(() => process.exit(code));
};
wrangler.on('exit', (code) => stop(code || 0));
['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => stop(0)));
