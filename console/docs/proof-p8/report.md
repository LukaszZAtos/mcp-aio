# P8: group icons and titles in the console tool list

Run on 2026-12-14T21:10:27.203Z against the built console on a temporary home.

| Check | Result | Detail |
| --- | --- | --- |
| catalog 200 | pass | status 200 |
| catalog tools | pass | 382 tools |
| catalog icons | pass | 358/382 tools carry three icons |
| catalog titles | pass | every title differs from the technical name |
| pl rows | pass | 368 rows rendered |
| pl row sample | pass | {"name":"agent_activity","label":"Recent activity of one agent or the whole fleet","visible":"Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok","imageSrc":"/icons/group-agent-48.png","imageLoaded":true,"imageAlt":""} |
| pl title label | pass | Recent activity of one agent or the whole fleet / Recent activity of one agent or the whole fleet |
| pl title is not the name | pass | Recent activity of one agent or the whole fleet vs agent_activity |
| pl name under the title | pass | Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok |
| pl icon path | pass | /icons/group-agent-48.png |
| pl icon loads | pass | naturalWidth > 0: true |
| pl icon decorative | pass | alt "" |
| pl inspector heading | pass | Recent activity of one agent or the whole fleet |
| en rows | pass | 368 rows rendered |
| en row sample | pass | {"name":"agent_activity","label":"Recent activity of one agent or the whole fleet","visible":"Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok","imageSrc":"/icons/group-agent-48.png","imageLoaded":true,"imageAlt":""} |
| en title label | pass | Recent activity of one agent or the whole fleet / Recent activity of one agent or the whole fleet |
| en title is not the name | pass | Recent activity of one agent or the whole fleet vs agent_activity |
| en name under the title | pass | Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok |
| en icon path | pass | /icons/group-agent-48.png |
| en icon loads | pass | naturalWidth > 0: true |
| en icon decorative | pass | alt "" |
| en inspector heading | pass | Recent activity of one agent or the whole fleet |
| de rows | pass | 368 rows rendered |
| de row sample | pass | {"name":"agent_activity","label":"Recent activity of one agent or the whole fleet","visible":"Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok","imageSrc":"/icons/group-agent-48.png","imageLoaded":true,"imageAlt":""} |
| de title label | pass | Recent activity of one agent or the whole fleet / Recent activity of one agent or the whole fleet |
| de title is not the name | pass | Recent activity of one agent or the whole fleet vs agent_activity |
| de name under the title | pass | Recent activity of one agent or the whole fleet agent_activity allow agents · ~119 tok |
| de icon path | pass | /icons/group-agent-48.png |
| de icon loads | pass | naturalWidth > 0: true |
| de icon decorative | pass | alt "" |
| de inspector heading | pass | Recent activity of one agent or the whole fleet |

All checks passed.
