# plan.json 형식

```json
{
  "baseUrlEnv": "STRATA_URL",
  "authEnv": "STRATA_CODE",
  "headers": { "Authorization": "Bearer {CODE}" },
  "endpoints": [
    { "id": "state", "path": "/api/state", "group": "상태", "desc": "팀·행사 상태" },
    { "id": "orders", "path": "/api/orders", "group": "주문", "desc": "주문 목록",
      "params": { "limit": 50 },
      "paginate": { "param": "cursor", "next": "next_cursor" } },
    { "id": "order_detail", "path": "/api/orders/{id}", "group": "주문", "desc": "주문 상세",
      "fill": { "id": "orders.id" } },
    { "id": "products", "path": "/api/products", "group": "상품",
      "paginate": { "mode": "page", "param": "page", "start": 1 } },
    { "id": "refund", "method": "POST", "path": "/api/refunds", "group": "반품", "desc": "환불 처리(쓰기)" }
  ]
}
```

## 칸 설명

| 칸 | 필수 | 뜻 |
|---|---|---|
| `baseUrlEnv`, `authEnv` | 아니오 | `.env`에서 서버 주소·팀 코드를 읽을 이름. 기본 `STRATA_URL`, `STRATA_CODE` |
| `headers` | 아니오 | 인증 머리글. `{CODE}` 자리에 팀 코드가 들어간다. 기본은 `Authorization: Bearer {CODE}`. 키트가 다른 방식(예: `x-team-code`)을 쓰면 키트 코드를 보고 맞춘다 |
| `id` | 예 | 영어·숫자로 짧게. `fill`에서 이 이름으로 가리킨다 |
| `path` | 예 | `/api/...`. 상세 조회처럼 값이 들어갈 자리는 `{이름}` |
| `method` | 아니오 | 기본 `GET`. GET이 아니면 호출하지 않고 보고서에 "쓰기 요청이라 호출하지 않음"으로 남는다 |
| `group` | 권장 | 업무 단위 이름(한국어). 보고서가 이 이름으로 묶는다 |
| `desc` | 권장 | 키트 문서에 적힌 설명을 한 줄로 |
| `params` | 아니오 | 고정 쿼리 값. 키트가 권하는 값만 쓴다 |
| `paginate` | 아니오 | 커서 방식: `{ "param": "cursor", "next": "응답 안 다음 커서 위치(점 경로)" }` · 쪽 방식: `{ "mode": "page", "param": "page", "start": 1 }`. 최대 `--max-pages`쪽(기본 3)까지만 받는다 |
| `fill` | `{자리}`가 있으면 예 | `{ "자리이름": "목록id.필드" }`. 목록 응답에서 그 필드 값을 앞에서 `--samples`개(기본 2) 가져와 채운다. 점 경로 가능(`orders.customer.id`) |
| `key` | 아니오 | 이 목록의 대표 id 필드. 기본 `id`. 연결을 찾을 때 쓴다 |
| `allowWrite` | 아니오 | 사용자가 승인한 쓰기 하나에만 `true`. 실행할 때 `--allow-write`도 함께 줘야 한다 |

## 키트에서 경로 찾는 요령
- SDK 코드에서 `fetch(`, `` `${url}/api/ ``, `request(`, `axios.` 를 찾으면 경로와 방식이 같이 보인다.
- 함수 이름이 `list…`, `get…`, `search…`면 GET, `create…`, `update…`, `submit…`, `approve…`, `cancel…`이면 쓰기일 가능성이 크다. 확실하지 않으면 `method`를 키트에 적힌 대로 둔다.
- 응답 안 다음 페이지 위치는 키트 예제나 첫 응답(`_explore/raw/*.json`)을 보고 정한다. 처음엔 `paginate` 없이 한 번 돌려 응답 모양을 본 뒤 추가해도 된다.
- 키트에 없는 경로를 짐작해 넣지 않는다(서약: 값을 무차별로 넣어 보지 않는다).

# columns.json 형식 (칸의 뜻)

`_explore/columns.template.json`을 복사해 채운 뒤 `_explore/columns.json`으로 저장한다. 기능 id → 칸 이름 → 뜻.

```json
{
  "orders": {
    "status": {
      "meaning": "주문이 지금 어느 단계인지. 결제 → 출고 → 배송완료로 흐르고 취소·반품으로 빠진다(추정)",
      "values": { "paid": "결제 완료, 출고 전", "returned": "받은 뒤 반품" }
    },
    "total": { "meaning": "주문 한 건의 결제 금액(원)" }
  }
}
```

- `meaning`이 빈칸이면 칸 이름으로 추정한 기본 뜻이 나온다.
- `values`는 값 종류가 적은 칸(상태값)에만 쓴다. 빈칸인 값은 표시하지 않는다.
- 응답에서 발견한 기능의 id는 `발견:/api/...` 형태 그대로 쓴다.
