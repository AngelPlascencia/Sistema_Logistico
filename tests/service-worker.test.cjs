const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const origin = 'http://localhost:8080';
const source = fs.readFileSync(path.join(__dirname, '../frontend/dist/sw.js'), 'utf8');

function worker({offline = false, status = 200} = {}) {
  const listeners = {}, stored = new Map(), written = [], installed = [], fetches = [];
  const key = request => new URL(typeof request === 'string' ? request : request.url, origin).href;
  const cache = {
    async addAll(urls) { installed.push(...urls); },
    async match(request) { return stored.get(key(request))?.clone(); },
    async put(request, response) { written.push(key(request)); stored.set(key(request), response); }
  };
  vm.runInNewContext(source, {
    URL,
    self: {
      location: new URL('/sw.js', origin),
      clients: {async claim() {}},
      addEventListener(type, handler) { listeners[type] = handler; }
    },
    caches: {async open() {return cache;}, async keys() {return [];}, async delete() {}},
    async fetch(request, options) {
      fetches.push({url:key(request), cache:options?.cache});
      if (offline) throw new Error('Offline');
      return new Response('Network content', {status});
    }
  });
  return {
    stored, written, installed, fetches,
    install() {
      let promise;
      listeners.install({waitUntil(value) {promise = value;}});
      return promise;
    },
    navigation(url,options){
      let response;const request=new Request(url,options);Object.defineProperty(request,'mode',{value:'navigate'});
      listeners.fetch({request,respondWith(value){response=value;}});return response;
    },
    request(url, options) {
      let response;
      listeners.fetch({request: new Request(url, options), respondWith(value) {response = value;}});
      return response;
    }
  };
}

test('installation retains the Vite shell and bundled static assets', async () => {
  const app = worker();
  await app.install();
  assert.ok(app.installed.length >= 7);
  assert.ok(app.installed.some(asset => /^\.\/assets\/.*\.js$/.test(asset)));
  assert.ok(app.installed.some(asset => /^\.\/assets\/.*\.css$/.test(asset)));
  assert.ok(app.installed.includes('./icon-512.png'));
  assert.ok(app.installed.every(asset => !asset.includes('auth') && !asset.includes('movimientos')));
});

test('API, authenticated, mutation and query requests are never intercepted', () => {
  const app = worker();
  for (const [url, options] of [
    ['http://localhost:8000/catalogos/productos'],
    [origin + '/auth/me'],
    [origin + '/movimientos/recepcion', {method: 'POST', body: '{}'}],
    [origin + '/index.html', {headers: {Authorization: 'Bearer test'}}],
    [origin + '/?access_token=test'],
    [origin + '/app.js?anything=test']
  ]) assert.equal(app.request(url, options), undefined, url);
  assert.deepEqual(app.written, []);
});

test('fresh shell content is used online and retained for the next offline load', async () => {
  const app = worker();
  app.stored.set(origin + '/index.html', new Response('Old style'));
  const response = await app.request(origin + '/index.html');
  assert.equal(await response.text(), 'Network content');
  assert.equal(await app.stored.get(origin + '/index.html').text(), 'Network content');
  assert.deepEqual(app.written, [origin + '/index.html']);
});

test('offline navigation serves the static shell without inventing API responses', async () => {
  const app = worker({offline: true});
  app.stored.set(origin + '/', new Response('<html>Login shell</html>'));
  assert.equal(await (await app.request(origin + '/')).text(), '<html>Login shell</html>');
  assert.equal(app.request(origin + '/catalogos/productos'), undefined);
  assert.deepEqual(app.written, []);
});

test('server errors are returned as errors and never replace a valid cached shell', async () => {
  const app = worker({status: 503});
  app.stored.set(origin + '/index.html', new Response('Valid script'));
  assert.equal((await app.request(origin + '/index.html')).status, 503);
  assert.deepEqual(app.written, []);
  assert.equal(await app.stored.get(origin + '/index.html').text(), 'Valid script');
});


test('entry HTML bypasses stale browser HTTP cache while static assets keep their cache policy', async () => {
  const app=worker();
  await app.request(origin+'/');await app.request(origin+'/index.html');await app.request(origin+'/manifest.webmanifest');
  assert.equal(app.fetches[0].cache,'no-store');assert.equal(app.fetches[1].cache,'no-store');assert.equal(app.fetches[2].cache,undefined);
});

test('canonical module navigation falls back to cached shell offline without caching API data',async()=>{
 const app=worker({offline:true});app.stored.set(origin+'/index.html',new Response('Cached PWA shell'));
 for(const path of ['/operacion/nueva?ticket=test','/operacion/unidades','/operacion/carga','/inventario','/plano','/sistema/catalogos','/sistema/movimientos','/sistema/importaciones?tipo=bascula','/sistema/usuarios','/sistema/sistema']){
  assert.equal(await(await app.navigation(origin+path)).text(),'Cached PWA shell');
 }
 assert.equal(app.navigation(origin+'/documentos/export/pdf'),undefined);
 assert.equal(app.navigation(origin+'/sistema/usuarios',{headers:{Authorization:'Bearer test'}}),undefined);
 assert.equal(app.navigation('https://other.example/operacion/nueva'),undefined);
 assert.equal(app.written.length,0);
});
