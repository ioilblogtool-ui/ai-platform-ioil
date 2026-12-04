// app.js의 ROUTES에서 [메서드, 경로 템플릿] 목록을 뽑는다 (router.use로 붙은 하위 라우터까지).
// 경로 템플릿의 매개변수는 `:이름` 그대로 둔다. 하위 라우터 마운트 경로의 매개변수는 이름이 남지 않아 `:param`이 된다.

// Express 4는 router.use 경로 문자열을 남기지 않고 정규식만 남긴다: ^(?:\/([^/]+?))\/sub\/?(?=\/|$)
function nestedMountPath(layer) {
  const src = layer.regexp.source;
  const path = src
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')     // 끝의 \/?(?=\/|$)
    .replace(/\(\[\^\\?\/\]\+\?\)/g, ':param')  // 매개변수 캡처 그룹
    .replace(/\(\?:|\)/g, '')                   // 비캡처 그룹 괄호
    .replace(/\\\//g, '/');
  if (!/^[\w\-/:]*$/.test(path)) throw new Error(`하위 라우터 경로를 해석하지 못함: ${src}`);
  return path;
}

function collect(router, prefix, endpoints) {
  for (const layer of router.stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) endpoints.push([method, prefix + layer.route.path]);
    } else if (layer.name === 'router' && layer.handle.stack) {
      collect(layer.handle, prefix + nestedMountPath(layer), endpoints);
    }
  }
}

/** @returns {Array<[string, string]>} [소문자 메서드, 경로 템플릿] */
function listEndpoints(routes) {
  const endpoints = [];
  for (const [mount, router] of routes) collect(router, mount, endpoints);
  return endpoints;
}

module.exports = { listEndpoints };
