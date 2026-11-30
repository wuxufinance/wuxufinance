# 第二阶段运行与恢复

当前专属模型迁移及核心课程保护已发布，`access_stage2.enforced=true`；普通学员及有效/到期会员的完整生产浏览器流程仍未全部验证。最新状态见[第三阶段验收报告](COMMERCE-STAGE3-RELEASE-2026-11-30.md)，历史基础部分报告保留其当时结论。

## 接口

`https://rplkepzclatvshvzjejz.supabase.co/functions/v1/course-access` 仅接受POST JSON。它不提供订单、价格写入或支付操作。公开请求可使用 `course`、`catalog`、`grade`、`download`、`labs`、`tool`；每个资源仍先检查发布状态及课程授权。付费匿名正文仅返回现行预览，文件及实验接口拒绝未授权访问。

登录请求使用真实 Supabase Access Token 的 `Authorization: Bearer …`。服务端向Auth验证用户，核对token的sub和session_id，数据库再查询会话、封禁状态及管理员角色。传入user_id、role、会员状态或本地时间不能替换请求者身份。Service Role Key只由Edge环境读取。

| action | 必要字段 | 使用者 |
| --- | --- | --- |
| summary | 无 | 登录者查询自己的授权、服务端时间及剩余秒数 |
| users | query：邮箱、昵称或ID | 管理员，最多100条 |
| user | user_id | 管理员查询该用户身份、授权及已发布课程访问判定 |
| internal_set | user_id、enabled布尔值、reason | 管理员设置内部身份，不自动授权 |
| grant | user_id、scope、request_key UUID、reason；可选starts_at、expires_at | 管理员创建独立内部免费授权，不产生付款记录 |
| revoke | entitlement_id、reason | 管理员只撤销source=internal的指定记录 |
| audit | 可选user_id | 管理员查询最近100条本接口权限变更日志 |
| course | course_id | 公开或授权资源读取 |
| download | course_id、file_id=workbook | 免费或合法授权者 |
| grade | course_id、course_revision、answers；登录者另传attempt_id UUID | 免费或合法授权者 |
| labs / tool | course_id；tool另传tool_id及inputs | 免费或合法授权者 |

单讲scope示例：`{"type":"course","course_ids":[1002],"series_ids":[],"include_future":false}`。

整套scope示例：`{"type":"series","course_ids":[],"series_ids":["personal-wealth"],"include_future":true}`。专业系列限规划第1—30讲，正式发布后自动继承，未发布始终不可见。

全站scope示例：`{"type":"all","course_ids":[],"series_ids":[],"include_future":true}`。expires_at省略/null为长期，指定期限必须大于开始时间及当前服务端时间。月度商业会员不通过此内部授权接口创建；隔离测试仅直接创建授权记录验证30天约束，不创建销售/订单。

现有角色student对应普通账户；student加internal_account=true对应内部身份；admin仍为独立管理员。具体授权与身份分开存储。现有合法manual/purchase授权不被内部撤销影响。普通用户读取自身授权通过summary，不直接开放授权表。

## 打包与验证

三份 `server/stage2-20261130*.sql` 为**已存在生产迁移的归档**，不是需要再次执行的迁移。新环境按先前schema、账户、商品迁移顺序后执行；正式项目禁止重复执行。

私有模型从受控备份恢复到公开仓库以外的模块，保留`privateModels`导出。运行 `node scripts/package-access.mjs /private/private-course-models.mjs /private/deployment`。打包目录禁止提交Git或放入dist。部署该目录的access-index.ts、access-api.mjs和private-course-models.mjs。已有模型备份在私有`wuxu_private.course_assets`中，RLS开启且浏览器角色无权限。

验证：`npm ci`、`npm run build`、`npm test`。完整课程私有导出留在仓库以外，再运行`npm run audit:courses -- /private/curriculum.json`和`node scripts/check-private-boundary.mjs /private/curriculum.json`。不得把真实课程、用户、权限或凭证放进测试夹具。

## 正式激活前仍须完成

1. 清除当前公开源及Pages中的付费专属模型、预览越界及其他可绕过副本；保留公共工具。私有后端计算与原工具逐项对照。
2. 免费全文需要可抓取的完整HTML，保持现有URL/Canonical/站点地图。四套首讲只在内容正式发布后开放，不补造未发布内容。
3. 接入前端服务端实验、匿名考试/资料、必要管理员入口及全部权限状态；完成桌面/手机真实浏览器测试。
4. 私有文件、受保护答案、所有旧接口、撤销与已打开页面缓存行为逐项验收。当前文件为每次请求后端验证并返回字节，不使用Storage签名URL，因此没有签名链接过期测试通过结论。
5. 当前及历史Pages、公开分支、工作流工件与第三方存档分别核验，明确历史副本无法收回。
6. 完成后才修改保护总开关和固定课程访问规则；不启用任何付款动作。

## 回滚

本次新增归档和测试不改变Pages。源码可用新的revert提交恢复，不改写历史。代码基线main为7448c370717c8cfe7c33221a8c05bfa50c179b8b，Pages为6c605b17ebfc179d395508fecd2f93220ac232e6；既有backup/before-access-stage2-20261130-main及-pages继续保留。

本次Edge v3相较v2仅新增三行注释和一行匿名管理请求提前拒绝。需要恢复时使用当前安全打包的相同三个文件，删去access-api.mjs中`const action=body.action`后新增的该检查块，重新部署course-access；保留Auth和数据库检查，保留私有模型及环境凭证。finance-api、pricing-catalog和Pages无需恢复。

总开关目前关闭，无需执行数据库回滚。不要删除新增列、表或合法授权。若后续启用后需紧急停用，在可信SQL控制台执行：

```sql
begin;
update public.zb_settings
set value=jsonb_set(value,'{enforced}','false'::jsonb)
where key='access_stage2';
select public.zb_access_enforced();
commit;
```

该开关只恢复判定分支，不会自动恢复已改写的course_access规则。若要恢复第二阶段前课程访问配置，先导出当前配置，在事务中逐行对照私有`zb_release_snapshots`的`before_access_stage2_20261130.content.access`，只恢复需要的mode/preview_sections，保留新增合法用户与授权。不要整体覆盖用户或学习记录。

## 2026-11-30 后续修复

以[资源保护修复记录](ACCESS-STAGE2-REPAIR-2026-11-30.md)和[实际部署记录](ACCESS-STAGE2-REPAIR-DEPLOYMENT-2026-11-30.md)为最新状态。当前公开脚本已清除1002的9个工具计算实现；三个原有独立公开工具只返回白名单计算结果，不能借此访问专属实验或课程文件。`public_tool`只接受household-budget、household-cashflow、annual-cashflow，不接受任意课程或模型ID。

course-access v5私有打包应将1002的wealthbudget、wealthcashflow、wealthannual、wealthspending、wealthsinking、wealthvariance、wealthaccumulation、wealthcost、wealthincomestress全部注册到privateModels。恢复v3的旧6项导出会使另外3项授权课程实验失效；原始模型源备份仍在私有表，禁止重新放入公开仓库。

正式权限总开关仍false，真实管理员/学员浏览器端到端验收后再决定激活；不要因界面有内部授权入口而认定此项已通过。未授权请求已按现有paid配置拒绝。所有收款和订单创建仍关闭。

## 第三阶段前置验收后的状态

已核验真实管理员正文、9个实验及受保护Excel；真实内部验收授权已撤销，无遗留有效测试授权。统一规则启用前对当前账户/游客逐讲比较，无访问差异；旧设置与访问配置在before_access_activation_20261130_stage3快照。第三阶段只有只读界面，无DDL或付费授权写入。当前付款继续关闭。回滚界面使用before-commerce-stage3备份的安全Pages，不要恢复泄露专属源的早期版本。
