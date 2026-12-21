// 파일 읽기 전용 스레드. 큰 파일이나 깨진 파일이 API 서버를 멈추지 않게 시간·메모리 한도를 두고 따로 돌린다.
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const TIMEOUT_MS = 60_000;
const MEMORY_MB = 512;

if (!isMainThread && workerData?.intakeRead) {
  const { readSource } = require('./intake-read');
  readSource(Buffer.from(workerData.bytes), workerData.kind)
    .then((value) => parentPort.postMessage({ value }), (err) => parentPort.postMessage({ code: err.code ?? 'UNREADABLE' }));
}

/** readSource()를 별도 스레드에서 실행한다. 실패하면 code가 붙은 오류 */
function readInWorker(buffer, kind, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const fail = (code) => reject(Object.assign(new Error(code), { code }));
    const worker = new Worker(__filename, {
      workerData: { intakeRead: true, bytes: buffer, kind },
      resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
      stdout: true, stderr: true, // 라이브러리 경고에 자료 내용이 섞여 로그에 남지 않게 버린다
    });
    const timer = setTimeout(() => { fail('READ_TIMEOUT'); worker.terminate(); }, timeoutMs);
    worker.once('message', ({ value, code }) => { if (value) resolve(value); else fail(code); worker.terminate(); });
    worker.once('error', () => fail('UNREADABLE')); // 메모리 한도 초과 포함
    worker.once('exit', () => { clearTimeout(timer); fail('UNREADABLE'); }); // 이미 끝났으면 아무 일도 없다
  });
}

module.exports = { readInWorker };
