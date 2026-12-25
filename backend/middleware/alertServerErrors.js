// 5xx로 끝난 응답을 알린다. 응답을 보낸 뒤에 실행하므로 요청 처리에 영향을 주지 않는다.
// 오류 종류는 예외를 잡은 곳이 res.locals.errorKind에 적어 둔 값을 쓴다 (없으면 상태 코드만 보낸다).
const { alertError, routeTemplate } = require('../lib/errorAlert');

function alertServerErrors(req, res, next) {
  res.once('close', () => {
    if (!res.headersSent || res.statusCode < 500) return;
    alertError({ where: `${req.method} ${routeTemplate(req)}`, status: res.statusCode, kind: res.locals.errorKind });
  });
  next();
}

module.exports = alertServerErrors;
