# vendor

- `rpack_map.bin`: RisuAI의 rpack 바이트 표 (Kwaroran, MIT/AGPL-3.0 이중 라이선스, `RPACK-LICENSE.md`).
  리스 모듈 파일(`module.risum`)을 읽고 쓰는 데만 써요. 리스 밖 앱에서 쓰면 AGPL-3.0을 따라야 해서,
  이 `botmaker/` 폴더 전체는 AGPL-3.0으로 공개해요(소스는 이 저장소 그대로).
- `maplibre/`: MapLibre GL JS 6.22.0 (BSD-3-Clause, `maplibre/LICENSE.txt`) — 🗺 세계 지도 그리기. 지도를 열 때만 불러요.
  파일 이름만 `.mjs` → `.js`로 바꿨어요(어느 서버에서나 모듈로 읽히게). 일꾼 파일 주소는 `worldmap.js`가 `setWorkerUrl`로 알려 줘요.
  `land-110m.json`: Natural Earth 110m 땅 모양(공개 저작물, world-atlas 2.0.2에서 GeoJSON으로 바꿈) — 지도 타일을 못 받을 때 대신 보여 줘요.
  지도 자료: OpenFreeMap 벡터 타일(© OpenMapTiles, © OpenStreetMap 기여자), 위치 다듬기: OpenStreetMap Nominatim(1초에 한 번, 결과는 기기에 저장).
