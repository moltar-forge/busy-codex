import { spawn } from 'node:child_process';

export function codexCall(codexPath, method, params = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(codexPath, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buffer = '';
    const timeout = setTimeout(() => finish(new Error('Codex usage request timed out')), 25000);
    let done = false;
    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      child.kill();
      if (error) reject(error); else resolve(result);
    }
    const send = value => child.stdin.write(JSON.stringify(value) + '\n');
    child.on('error', error => finish(error));
    child.stdin.on('error', error => finish(error));
    child.on('exit', () => finish(new Error('Codex app-server exited before returning usage')));
    child.stdout.on('data', chunk => {
      buffer += chunk.toString();
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          if (message.error) { finish(new Error('Codex initialization failed')); return; }
          send({ method: 'initialized' });
          send({ id: 2, method, params });
        }
        if (message.id === 2) {
          if (message.error) finish(new Error('Codex request failed: ' + method));
          else finish(null, message.result);
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'busy_codex_usage', version: '1.0.0' } } });
  });
}
