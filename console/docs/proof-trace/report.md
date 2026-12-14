# Trace column and filter, checked in the browser

Home: /tmp/trace-proof-DbN8VE
Calls: traceparent 4bf92f3577b34da6a3ce929d0e0e4736, no traceparent, malformed traceparent, traceparent 4bf92f3577b34da6a3ce929d0e0e4736.

| Check | Result | Detail |
| --- | --- | --- |
| aria pl | pass | Filtruj po traceId / expected Filtruj po traceId |
| header pl | pass | Trace / expected Trace |
| placeholder pl | pass | Filtruj po traceId / expected Filtruj po traceId |
| pl cells | pass | 4 rows with a 32-hex id, all cells: 4bf92f3577b34da6a3ce929d0e0e4736 | 08c09b05ff778ce06b40f93bdfa85ad6 | be58d5d1cafdbd92d31c41d4b2984f28 | 4bf92f3577b34da6a3ce929d0e0e4736 | — | — | — | — | — |
| pl single length | pass | lengths 32 |
| pl filter target | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| pl filter narrows | pass | 9 -> 2 rows |
| pl filter keeps one id | pass | 4bf92f3577b34da6a3ce929d0e0e4736 | 4bf92f3577b34da6a3ce929d0e0e4736 |
| pl filter value | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| pl clear restores | pass | 2 -> 9 rows, expected 9 |
| pl 1440 layout | pass | {"pageOverflow":0,"tableOverflow":0,"wrapper":1174,"table":1174,"columns":[132,306,67,176,107,85,164,137]} |
| pl 1024 without trace column | info | {"wrapper":758,"table":758} |
| pl 1024 layout | pass | {"pageOverflow":0,"tableOverflow":0,"wrapper":758,"table":758,"columns":[108,152,51,68,86,67,114,112]} |
| pl 2560 layout | pass | {"pageOverflow":0,"tableOverflow":0,"wrapper":1406,"table":1406,"columns":[163,377,82,176,132,105,202,169]} |
| aria en | pass | Filter by traceId / expected Filter by traceId |
| header en | pass | Trace / expected Trace |
| placeholder en | pass | Filter by traceId / expected Filter by traceId |
| en cells | pass | 4 rows with a 32-hex id, all cells: 4bf92f3577b34da6a3ce929d0e0e4736 | 08c09b05ff778ce06b40f93bdfa85ad6 | be58d5d1cafdbd92d31c41d4b2984f28 | 4bf92f3577b34da6a3ce929d0e0e4736 | — | — | — | — | — |
| en single length | pass | lengths 32 |
| en filter target | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| en filter narrows | pass | 9 -> 2 rows |
| en filter keeps one id | pass | 4bf92f3577b34da6a3ce929d0e0e4736 | 4bf92f3577b34da6a3ce929d0e0e4736 |
| en filter value | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| en clear restores | pass | 2 -> 9 rows, expected 9 |
| en 1440 layout | pass | {"pageOverflow":0,"tableOverflow":0,"wrapper":1174,"table":1174,"columns":[131,303,66,176,106,84,163,144]} |
| aria de | pass | Nach Trace-ID filtern / expected Nach Trace-ID filtern |
| header de | pass | Trace-ID / expected Trace-ID |
| placeholder de | pass | Nach Trace-ID filtern / expected Nach Trace-ID filtern |
| de cells | pass | 4 rows with a 32-hex id, all cells: 4bf92f3577b34da6a3ce929d0e0e4736 | 08c09b05ff778ce06b40f93bdfa85ad6 | be58d5d1cafdbd92d31c41d4b2984f28 | 4bf92f3577b34da6a3ce929d0e0e4736 | — | — | — | — | — |
| de single length | pass | lengths 32 |
| de filter target | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| de filter narrows | pass | 9 -> 2 rows |
| de filter keeps one id | pass | 4bf92f3577b34da6a3ce929d0e0e4736 | 4bf92f3577b34da6a3ce929d0e0e4736 |
| de filter value | pass | 4bf92f3577b34da6a3ce929d0e0e4736 |
| de clear restores | pass | 2 -> 9 rows, expected 9 |
| de 1440 layout | pass | {"pageOverflow":0,"tableOverflow":0,"wrapper":1174,"table":1174,"columns":[135,314,69,176,110,79,168,124]} |
| traceA visible | pass | 4bf92f3577b34da6a3ce929d0e0e4736,08c09b05ff778ce06b40f93bdfa85ad6,be58d5d1cafdbd92d31c41d4b2984f28,4bf92f3577b34da6a3ce929d0e0e4736 |
| generated ids differ | pass | 08c09b05ff778ce06b40f93bdfa85ad6,be58d5d1cafdbd92d31c41d4b2984f28 |

All checks passed.
