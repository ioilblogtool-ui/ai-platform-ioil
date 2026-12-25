// Express 4는 async 핸들러가 던진 예외를 에러 핸들러로 넘기지 않아, 잡지 않으면 서버 프로세스가 종료된다.
// app.js가 ROUTES 전체에 한 번 적용하므로 라우트 파일마다 감싸지 않아도 된다.
const WRAPPED = Symbol('asyncRoutes');

function forwardErrors(handler) {
  if (handler.length > 3 || handler[WRAPPED]) return handler; // 인자 4개는 에러 핸들러
  const wrapped = (req, res, next) => {
    const result = handler(req, res, next); // 동기 예외는 Express가 잡는다
    if (typeof result?.catch === 'function') result.catch(next);
    return result;
  };
  wrapped[WRAPPED] = true;
  return wrapped;
}

/** 라우터와 하위 라우터의 모든 핸들러가 던진 예외를 앱의 에러 핸들러로 보낸다. 여러 번 불러도 된다 */
function forwardAsyncErrors(router) {
  for (const layer of router.stack) {
    if (layer.route) {
      for (const inner of layer.route.stack) inner.handle = forwardErrors(inner.handle);
    } else if (layer.handle.stack) {
      forwardAsyncErrors(layer.handle);
    } else {
      layer.handle = forwardErrors(layer.handle);
    }
  }
}

module.exports = { forwardAsyncErrors };
