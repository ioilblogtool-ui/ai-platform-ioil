// 공고가 요구하는 아키텍처 역량을 단어로 찾는다 (AI를 쓰지 않는다). 영역의 키는 lib/careerSkills.js와 같다.
// 단어 규칙은 관심 조건과 같다: 띄어쓰기는 있어도 없어도 맞고, 영문은 단어 단위로 비교한다.
// 같은 단어로 내 이력도 찾으므로(lib/careerGap.js) 자격증 이름도 넣는다. 단어를 바꾸면 collect.js의 RULES_VERSION을 올린다
const { toRegExp } = require('./criteria');

const NEEDS = {
  application: [
    ['MSA', ['msa', 'microservice', 'microservices', '마이크로서비스', '마이크로 서비스']], ['Java', ['java', '자바']], ['Spring', ['spring', 'springboot', '스프링']], ['Kotlin', ['kotlin', '코틀린']],
    ['Python', ['python', '파이썬']], ['Node.js', ['node.js', 'nodejs', 'nestjs']], ['API 설계', ['api 설계', 'rest api', 'restful', 'openapi']], ['DDD', ['ddd', '도메인 주도', '헥사고날']],
    ['설계 표준', ['아키텍처 표준', '개발 표준', '표준 아키텍처', '표준 프레임워크', '공통 프레임워크', '설계 표준']], ['현대화', ['현대화', 'modernization', '레거시 전환', '레거시 개선', '차세대']],
    ['대용량 처리', ['대용량 트래픽', '대규모 트래픽', '대용량 처리', '고가용성']],
  ],
  cloud: [
    ['AWS', ['aws', 'amazon web services', '아마존 웹 서비스', 'saa', 'sap-c02']], ['Azure', ['azure', '애저']], ['GCP', ['gcp', 'google cloud']], ['네트워크 설계', ['vpc', '네트워크 설계', '네트워크 구성', '네트워크 아키텍처', 'transit gateway']],
    ['Landing Zone', ['landing zone', '랜딩존', 'control tower']], ['Terraform·IaC', ['terraform', '테라폼', 'iac', 'cloudformation']], ['클라우드 전환', ['클라우드 전환', '클라우드 마이그레이션', 'cloud migration', '클라우드 네이티브', 'cloud native']],
  ],
  infra: [
    ['Kubernetes', ['kubernetes', 'k8s', 'eks', 'aks', 'gke', '쿠버네티스', 'openshift', 'cka', 'ckad']], ['컨테이너', ['docker', '도커', '컨테이너']], ['Linux', ['linux', '리눅스', 'unix']],
    ['WAS', ['tomcat', '톰캣', 'jeus', '제우스', 'weblogic', 'jboss', 'web/was', '미들웨어']], ['용량 산정', ['용량 산정', '용량 설계', 'capacity planning', '사이징']],
    ['CI/CD', ['ci/cd', 'cicd', 'jenkins', '젠킨스', 'gitops', 'argocd', 'argo cd', 'github actions', '배포 자동화']], ['모니터링', ['모니터링', 'observability', 'prometheus', '프로메테우스', 'grafana', 'datadog']],
  ],
  data: [
    ['RDB', ['rdbms', 'rdb', 'oracle', 'mysql', 'mariadb', 'postgresql', 'postgres', 'mssql', '오라클']], ['NoSQL·캐시', ['nosql', 'mongodb', 'redis', 'cassandra', 'dynamodb']], ['DB 설계', ['db 설계', '데이터베이스 설계', '데이터 모델링', '데이터 모델', 'erd']],
    ['데이터 이행', ['데이터 이행', '데이터 이관', '데이터 마이그레이션', 'db 마이그레이션']], ['데이터 플랫폼', ['데이터 플랫폼', '데이터 파이프라인', 'etl', 'spark', 'hadoop', 'airflow', '데이터 웨어하우스', '데이터 레이크']], ['검색 엔진', ['elasticsearch', 'opensearch', '엘라스틱서치']],
  ],
  integration: [
    ['Kafka', ['kafka', '카프카']], ['메시징', ['rabbitmq', 'activemq', '메시지 큐', 'message queue', '이벤트 기반', 'event-driven', 'event driven']], ['API Gateway', ['api gateway', 'api 게이트웨이']],
    ['EAI·ESB', ['eai', 'esb', '시스템 연계', '인터페이스 설계', '인터페이스 연계']], ['gRPC·GraphQL', ['grpc', 'graphql']],
  ],
  security: [
    ['인증·인가', ['oauth', 'oauth2', 'oauth 2.0', 'oidc', 'sso', 'jwt', 'keycloak', '인증/인가', '인증·인가', '인증 및 인가']], ['IAM', ['iam', '접근 제어', '권한 관리']], ['DevSecOps', ['devsecops', '시큐어 코딩', '취약점']], ['보안 설계', ['보안 아키텍처', '보안 설계', '보안 정책', '개인정보보호', '개인정보 보호']],
  ],
  ai: [
    ['LLM', ['llm', '생성형 ai', '생성 ai', 'genai', 'generative ai', '거대언어모델']], ['RAG', ['rag', '벡터 db', 'vector db', '벡터 검색']], ['AI Agent', ['ai agent', 'agentic', 'ai 에이전트', '에이전트 개발', 'langchain', 'langgraph', 'mcp']],
    ['MLOps', ['mlops', 'llmops']], ['AI 플랫폼', ['ai 플랫폼', 'ai 서비스', 'llm gateway']],
  ],
  leadership: [
    ['기술 리딩', ['기술 리딩', '기술 리더', '기술 리드', '테크 리드', '테크리드', 'tech lead', 'technical lead', '멘토링', '파트 리딩', '팀 리딩']], ['프로젝트 관리', ['프로젝트 관리', '프로젝트 리딩', '프로젝트 리드', 'pm', 'pl', '일정 관리']],
    ['기술 제안', ['제안서', '기술 제안', '사업 제안', 'rfp', '기술 컨설팅', 'it 컨설팅']], ['공수 산정', ['공수', '견적']], ['의사결정', ['기술 의사결정', '기술적 의사결정', '아키텍처 의사결정', '기술 검토', '기술 선정']],
  ],
};
const WORDS = Object.entries(NEEDS).flatMap(([area, list]) => list.map(([name, words]) => ({ area, name, re: toRegExp(words) })));
const cut = (s, n = 90) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 나눈 본문에서 영역마다 필요한 것(must: 자격요건·담당업무)과 우대(must=false)를 찾는다. 근거는 짧은 문장 하나만 남긴다
 * @returns {{ area, must, words: string[], quote }[]}
 */
function findNeeds({ require: need, duty, prefer }) {
  const out = [];
  for (const area of Object.keys(NEEDS)) {
    const words = WORDS.filter((w) => w.area === area);
    let known = [];
    for (const [must, lines] of [[true, [...need, ...duty]], [false, prefer]]) {
      const found = words.filter((w) => !known.includes(w.name) && lines.some((l) => w.re.test(l)));
      if (!found.length) continue;
      known = found.map((w) => w.name);
      out.push({ area, must, words: known, quote: cut(lines.find((l) => found.some((w) => w.re.test(l))).replace(/^[\s\-·•ㆍ*▪]+/, '')) });
    }
  }
  return out;
}

module.exports = { NEEDS, WORDS, findNeeds };
