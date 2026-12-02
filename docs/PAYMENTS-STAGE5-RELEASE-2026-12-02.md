# 戊戌第五阶段验收报告（2026-12-02）

结论：完成关闭状态的支付基础设施、隔离模拟业务流程及安全边界；目标服务商 NOWPayments 尚未完成商户/沙盒配置，不属于真实支付已接通。正式订单及收款关闭，不进入第六阶段。专业个人投资者与长期财富管理实战课程继续为核心课程，价格不变。

状态口径：**实际完成**指代码或数据库已实现；**模拟测试通过**不代表服务商沙盒或主网到账通过；**真实只读验证**不代表转账测试；**待配置/待验证**不标记完成。

| 序号 | 验收项 | 结果与证据 |
|---|---|---|
| 1 | 前四阶段前置验收 | 定价72项、权限134项、购买界面51项、订单89项及真实12连接订单91项测试通过；正式匿名43讲目录/42讲免费/1讲付费锁定与资源拒绝复核见运行记录。正式用户登录及内部账户人工场景未使用真实账户重测，以隔离角色测试为证，不宣称全部生产认证流程通过。 |
| 2 | 实际完成功能 | provider-neutral服务层、订单快照支付请求、独立双网络请求、状态/金额/异常/回调队列/唯一事件/幂等/最小管理员查询、私人支付页面、生产关闭保护。 |
| 3 | 服务商核验配置 | 用户指定 NOWPayments。已核验官方API、IPN、条款与沙盒说明；未注册、未接受收费协议、未配置商户或结算账户。条款存在英国等地区限制，实际经营主体及适用资格待确认。 |
| 4 | 支付适配器 | 通用业务适配器及隔离模拟实现完成；NOWPayments官方沙盒查询与排序JSON/HMAC-SHA512验签辅助完成并模拟测试。真实请求创建因商户缺失及直接USDT价格快照/最低金额未验证而明确拒绝，不能称为正式接通。 |
| 5 | TRC20 | 官方Tether合约核验；只读TRON主网合约6位精度、正确创世块及solidified查询成功。模拟合法/失败/错误合约/地址/最终性测试通过，无真实转账。 |
| 6 | ERC20 | 官方Tether合约核验；RPC模拟解析、finalized与重组检查测试通过。公共Ethereum RPC本次未成功返回，实际主网读取及到账未验证。 |
| 7 | 支付请求 | 单讲、整套、30天会员与订单价格快照一致；拒绝他人/过期/取消/非法网络/客户端金额；切换不重置期限。仅隔离测试可创建，生产接口和数据库均拒绝。 |
| 8 | 地址与二维码 | 隔离环境使用不可转账TEST_ONLY地址、明确禁止转账的测试二维码，网络/金额/请求一致。正式页面不输出地址或二维码，付款按钮禁用。真实地址分配及钱包二维码兼容性待服务商配置。 |
| 9 | 链上交易验证 | 只读双链验证器检查网络/创世块/官方合约精度/receipt结果/Transfer事件/收款地址/区块规范性与最终性；23项链适配器及服务商辅助模拟检查通过，未验证真实主网付款。 |
| 10 | 网络确认 | TRON采用solidified，Ethereum采用finalized标签；未发明固定确认次数。服务商最终确认规则及可信正式节点待配置核验。 |
| 11 | 金额 | 精确最小单位整数/精确numeric，分别记录应付、链上毛额、服务商毛额、商户费和净结算；商户费不会误判少付。模拟通过。 |
| 12 | 支付不足 | 精确记录差额及转账，保持不足，不授予权益；多笔不自动累加成足额。模拟通过。 |
| 13 | 超额支付 | 保留实际金额/超额/证据并人工核对，不变余额、不额外授权、不自动退款。模拟通过。 |
| 14 | 超时到账 | 取消、到期、网络切换旧请求及延迟确认保留记录进入异常，不恢复订单、不转关联新订单。模拟通过。 |
| 15 | 重复交易 | 环境+网络+哈希+事件索引唯一；12个真实数据库连接并发观察同一事件仅一转账和一确认事件。 |
| 16 | 回调验签 | 独立模拟协议合法/错误/过期/重复检查通过；NOWPayments官方HMAC-SHA512辅助验证模拟通过。真实NOWPayments回调尚未验证；生产入口503且不入库。 |
| 17 | 幂等并发 | 请求别名持久保存、唯一活动请求、数据库事务/锁；12连接并发预留仅一请求、一个服务商分配权；回调租约、重试、重复观察与未知分配查询恢复通过。 |
| 18 | 状态 | 创建、待支付、确认中、已确认、不足、超额、异常、取消、过期、网络替换；核验后取消/到期不覆盖，重组显示待核对。订单业务完成与权限未触发。 |
| 19 | 最小管理 | 数据库管理员角色核验后可按订单/哈希查询、看转账/脱敏回调/异常、写说明和受限重新核验；没有直接付款成功、退款、转账或授权操作。生产认证管理员人工UI待验证。 |
| 20 | 数据库迁移 | 20261202071732_payments_stage5_closed；新增7张后端表，复用阶段4订单和价格快照；保存原订单函数定义及配置回滚快照。未建钱包/余额/退款模块。 |
| 21 | RLS安全 | 7张新表RLS全部启用，anon/authenticated表授权0、worker执行权false。真实生产worker拒绝、live配置变更拒绝。无敏感密钥写入公开文件。既有泄露密码保护未启用警告保留，见风险段。 |
| 22 | 环境隔离 | 独立PGlite/临时PostgreSQL合成身份与课程，生产新7表全部0行；生产环境身份不可切换，测试适配器不包含在生产Edge依赖。 |
| 23 | 功能开关 | production/off，merchant_verified=false、live_authorized=false；阶段4订单enabled=false/payments_enabled=false；旧支付开关仍关闭。前端参数不能切环境，数据库也拒绝启用。 |
| 24 | 与授权隔离 | 支付代码不调用旧结算、钱包或自动履约；仅产生隔离唯一证据事件供未来验收。课程、商品和既有授权哈希前后一致，测试无课程/会员新增授权。 |
| 25 | 测试范围 | 全套npm test通过；新支付103项、链辅助23项、UI12项；真实12连接支付107项、订单91项通过。服务商沙盒调用0、区块链测试网转账0、真实主网转账0、实际商户费用0。手机350px、平板768px、桌面页面检查；表格/多行公式/预算输入错误与恢复实测。 |
| 26 | 文件清单 | 见本报告末尾完整清单；生成HTML仅更新共同资源版本。无课程正文变更。 |
| 27 | Git提交 | 应用提交5f565e8151a0676e7b50b44a831acfb498e68084；Pages提交3614a4999d235bef95454ed4a6b9dc436450ac2d。基线main 98daf5a889d88f360dc4da0c54ff627443d12bb7，原部署源码82ea5249cb3563caa210f5c88d5d0c247eb7c861。 |
| 28 | 正式部署 | 数据库迁移已应用；payment-service v1、stage5-payment-webhook v1、order-management v2已部署。GitHub Pages已发布，构建/部署全部成功；136个公开文件SHA256逐一一致，source-commit.txt指向5f565e8151a0676e7b50b44a831acfb498e68084。 |
| 29 | 网站回归 | 完整私有课程审计43讲/818单元/1106表格/1394公式/186工具，问题0；公开SEO75页/71站点地图/3751内部链接，问题0，私人支付/订单不入地图；正式匿名访问复核通过：42免费/1付费锁定，付费工具/实验/下载403，匿名管理401；3个公开计算器结果匹配、免费Excel返回ZIP、测验评分正常。 |
| 30 | 未完成与原因 | NOWPayments实际商户、沙盒、直接USDT价格/最低金额、真实地址分配、真实回调和双链主网到账均待配置验证；生产调度未配置，生产模式明确不处理。缺凭证和主体信息不会冒充接通。 |
| 31 | 需提供/配置 | 实际经营主体注册地区、NOWPayments资格/KYB及数字教育业务许可确认；后续通过可信服务端配置沙盒API/IPN密钥、商户标识、节点及费率/最低金额规则。不要在聊天或GitHub提交密钥。 |
| 32 | 风险限制 | 只完成隔离支付验证，不能对真实资金作到账保证。历史确认事件不等于持续有效，阶段6消费前须重查规范链/当前状态。既有认证邮件及泄露密码保护配置限制未因本阶段改变。 |
| 33 | 回滚 | 两个备份分支、原函数私有快照和关闭开关均可执行；见PAYMENTS-STAGE5-OPERATIONS.md。前端可恢复原gh-pages；保留业务历史，禁止删表或覆盖整库。 |
| 34 | 第六阶段建议 | 等用户验收及新指令，再设计唯一支付凭证消费、授权事务/续费/到期/失败补偿；本阶段未实现上述功能。正式收款继续等待第八阶段整体验收和明确授权。 |

## 数据完整性及生产检查

- 课程哈希：94bf20738f59035d821bcab10bca382e；商品哈希：ee3d064da0abf1efd44ee34c2dda08e7；授权哈希：a9219bbd77e67b8701b0c4ebd29445de。迁移前后一致。
- 生产订单0、新支付7表全部0；既有wallets=2保持原状，不表示本阶段创建钱包或付款。
- payment-service健康查询200/off；未登录创建401；生产回调503/PAYMENTS_CLOSED；order-management未登录创建401。私人响应均no-store。
- 服务端直接worker写处理及将mode设为live的可信SQL尝试均被拒绝，异常事务已回滚，不写模拟业务数据。
- 数据库安全顾问的后端专用表“RLS无策略”INFO表示默认拒绝客户端，不是新增公开读取。既有Leaked Password Protection Disabled WARN需后续启用可用的认证保护，官方说明：https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection 。没有为通过检查降低权限。

## 官方核验资料与运行方法

服务商条款、官方合约、双链最终性和运行/回滚步骤见[支付运行说明](PAYMENTS-STAGE5-OPERATIONS.md)。验收不以模拟结果替代真实商户接口、沙盒或主网验证。

## 新增及修改文件
- `.github/workflows/pages.yml`
- `content/generated-pages.json`
- `content/public-content.mjs`
- `dist/about/index.html`
- `dist/access-client.js`
- `dist/account-admin.js`
- `dist/account-center.js`
- `dist/admin.js`
- `dist/app.js`
- `dist/auth-nav.js`
- `dist/auth-ui.js`
- `dist/bootstrap.js`
- `dist/commerce-admin.js`
- `dist/commerce-data.js`
- `dist/commerce-model.js`
- `dist/commerce-page.js`
- `dist/commerce-ui.js`
- `dist/course-content.js`
- `dist/courses.js`
- `dist/courses/foundations/index.html`
- `dist/courses/foundations/lesson-01/index.html`
- `dist/courses/foundations/lesson-02/index.html`
- `dist/courses/foundations/lesson-03/index.html`
- `dist/courses/foundations/lesson-04/index.html`
- `dist/courses/foundations/lesson-05/index.html`
- `dist/courses/foundations/lesson-06/index.html`
- `dist/courses/foundations/lesson-07/index.html`
- `dist/courses/foundations/lesson-08/index.html`
- `dist/courses/foundations/lesson-09/index.html`
- `dist/courses/foundations/lesson-10/index.html`
- `dist/courses/foundations/lesson-11/index.html`
- `dist/courses/foundations/lesson-12/index.html`
- `dist/courses/foundations/lesson-13/index.html`
- `dist/courses/foundations/lesson-14/index.html`
- `dist/courses/foundations/lesson-15/index.html`
- `dist/courses/foundations/lesson-16/index.html`
- `dist/courses/foundations/lesson-17/index.html`
- `dist/courses/foundations/lesson-18/index.html`
- `dist/courses/foundations/lesson-19/index.html`
- `dist/courses/foundations/lesson-20/index.html`
- `dist/courses/foundations/lesson-21/index.html`
- `dist/courses/foundations/lesson-22/index.html`
- `dist/courses/foundations/lesson-23/index.html`
- `dist/courses/foundations/lesson-24/index.html`
- `dist/courses/foundations/lesson-25/index.html`
- `dist/courses/foundations/lesson-26/index.html`
- `dist/courses/foundations/lesson-27/index.html`
- `dist/courses/foundations/lesson-28/index.html`
- `dist/courses/foundations/lesson-29/index.html`
- `dist/courses/foundations/lesson-30/index.html`
- `dist/courses/foundations/lesson-31/index.html`
- `dist/courses/foundations/lesson-32/index.html`
- `dist/courses/foundations/lesson-33/index.html`
- `dist/courses/foundations/lesson-34/index.html`
- `dist/courses/foundations/lesson-35/index.html`
- `dist/courses/foundations/lesson-36/index.html`
- `dist/courses/foundations/lesson-37/index.html`
- `dist/courses/foundations/lesson-38/index.html`
- `dist/courses/foundations/lesson-39/index.html`
- `dist/courses/foundations/lesson-40/index.html`
- `dist/courses/fund-management/index.html`
- `dist/courses/global-macro/index.html`
- `dist/courses/global-macro/lesson-01/index.html`
- `dist/courses/index.html`
- `dist/courses/personal-wealth/index.html`
- `dist/courses/personal-wealth/lesson-01/index.html`
- `dist/courses/personal-wealth/lesson-02/index.html`
- `dist/courses/valuation-modeling/index.html`
- `dist/finance-admin.js`
- `dist/finance-center.js`
- `dist/guides/bond-funds-losses/index.html`
- `dist/guides/gdp-stock-market/index.html`
- `dist/guides/household-balance-sheet/index.html`
- `dist/guides/household-budget-cashflow/index.html`
- `dist/guides/index.html`
- `dist/guides/inflation-purchasing-power/index.html`
- `dist/guides/interest-rates-asset-prices/index.html`
- `dist/index.html`
- `dist/inline-labs.js`
- `dist/internal-access-admin.js`
- `dist/membership/index.html`
- `dist/order-model.js`
- `dist/order-page.js`
- `dist/order/index.html`
- `dist/orders/index.html`
- `dist/payment-model.js`
- `dist/payment-page.js`
- `dist/payment-policy/index.html`
- `dist/payment/index.html`
- `dist/platform.js`
- `dist/pricing-display.js`
- `dist/pricing/index.html`
- `dist/privacy/index.html`
- `dist/public-course-links.js`
- `dist/public-reader.js`
- `dist/public-tool-models.js`
- `dist/public-tools.js`
- `dist/public.css`
- `dist/purchase/index.html`
- `dist/robots.txt`
- `dist/terms/index.html`
- `dist/tools/annual-cashflow/index.html`
- `dist/tools/bond-price/index.html`
- `dist/tools/growth-rates/index.html`
- `dist/tools/household-balance/index.html`
- `dist/tools/household-budget/index.html`
- `dist/tools/household-cashflow/index.html`
- `dist/tools/index.html`
- `dist/tools/purchasing-power/index.html`
- `docs/PAYMENTS-STAGE5-OPERATIONS.md`
- `docs/PAYMENTS-STAGE5-RELEASE-2026-12-02.md`
- `package.json`
- `scripts/build-public.mjs`
- `scripts/verify-public.mjs`
- `server/nowpayments-stage5.mjs`
- `server/order-api.mjs`
- `server/payment-api.mjs`
- `server/payment-chain.mjs`
- `server/payment-service.mjs`
- `server/payment5-index.ts`
- `server/payment5-webhook-index.ts`
- `server/payments-stage5.sql`
- `supabase/migrations/20261202071732_payments_stage5_closed.sql`
- `tests/helpers/payment-db.mjs`
- `tests/helpers/payment-mock.mjs`
- `tests/payment-chain-stage5.test.mjs`
- `tests/payment-ui-stage5.test.mjs`
- `tests/payments-stage5.test.mjs`

## 最终部署证据

- 应用提交：`5f565e8151a0676e7b50b44a831acfb498e68084`；Pages提交：`3614a4999d235bef95454ed4a6b9dc436450ac2d`。
- [应用CI检查通过](https://github.com/wuxufinance/wuxufinance/actions/runs/46832178005)，包括npm ci、build、全部测试、真实订单及支付并发测试与生成文件一致性。
- [GitHub Pages部署成功](https://github.com/wuxufinance/wuxufinance/actions/runs/46832492215)。
- 136个正式公开文件逐一SHA256匹配，问题0；四套单讲/整套及月度会员价格与后端一致，checkout_enabled=false。
- [正式支付信息页](https://wuxufinance.github.io/wuxufinance/payment/)浏览器验收：noindex,nofollow、付款禁用、无二维码/地址；桌面无横向溢出。手机/平板已在相同源码的隔离界面验收。
- 安全顾问38条后端表RLS默认拒绝INFO，1条开发前已有泄露密码保护WARN，无新增WARN/ERROR。
- 生产7张支付表均0记录，真实转账/商户沙盒调用/新付费授权均0。没有启动第六阶段或正式收款。

前端紧急回滚可在有推送权限的干净工作区执行（保留审计）：

```bash
git fetch origin gh-pages
git switch --create rollback-stage5-pages origin/gh-pages
git revert --no-edit 3614a4999d235bef95454ed4a6b9dc436450ac2d
git push origin HEAD:gh-pages
```

随后确认Pages部署成功与source标记恢复原版本。数据库与Edge可保留关闭状态；需要恢复订单函数时按运行说明使用私有快照，先确认没有支付凭证，禁止删除历史。
