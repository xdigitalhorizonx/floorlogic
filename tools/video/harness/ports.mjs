// Every server the film tools start listens on 127.0.0.1 inside ONE fixed port range, so the
// film never collides with other local servers (dev servers, other tools' test harnesses).
//   FL_PORTS=4480-4488 (default). The first free port in the range is taken.
// Chrome is driven over a pipe (no DevTools port), and its dead proxy points at FL_DEAD_PROXY_PORT
// (default 4489, never listened on), so nothing else is opened.
export const PORT_RANGE = (() => {
  const m = String(process.env.FL_PORTS || '4480-4488').match(/^(\d+)-(\d+)$/);
  if (!m) throw new Error('FL_PORTS must look like 4480-4488');
  return [+m[1], +m[2]];
})();
export const DEAD_PROXY_PORT = +(process.env.FL_DEAD_PROXY_PORT || 4489);

// Listen on the first free port of the range (127.0.0.1 only). Resolves to the port.
export function listenInRange(server, [from, to] = PORT_RANGE) {
  return new Promise((resolve, reject) => {
    let port = from;
    const tryNext = () => {
      if (port > to) { reject(new Error(`no free port in ${from}-${to} (FL_PORTS)`)); return; }
      const onErr = (e) => { server.removeListener('listening', onOk); if (e.code === 'EADDRINUSE' || e.code === 'EACCES') { port++; tryNext(); } else reject(e); };
      const onOk = () => { server.removeListener('error', onErr); resolve(server.address().port); };
      server.once('error', onErr);
      server.once('listening', onOk);
      server.listen(port, '127.0.0.1');
    };
    tryNext();
  });
}
