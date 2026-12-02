# 第五阶段支付系统运行说明

本阶段仅发布关闭状态的支付基础设施。目标服务商为 NOWPayments；商户、沙盒凭证、经营主体适用性及 USDT 价格快照兼容性尚未验证。不得开启正式收款，也不得消费支付确认事件来授予课程或会员。

## 边界与接口

- 新接口 `payment-service`：经过 Auth 用户验证、真实 session 与数据库账户状态检查后提供本人支付查询。管理员身份重新查询数据库，不信任 JWT 自填角色。`stage5-payment-webhook` 生产入口始终拒绝处理回调。
- `payment-service` 的 `GET` 仅返回关闭状态；其余查询为 POST，私人响应 `private, no-store`。客户端仅提交订单编号、TRC20/ERC20、UUID 幂等标识；不能提交金额、账户、地址、环境或付款状态。
- 独立 `payment-service.mjs` 对接 provider-neutral 适配器。旧版 USD 换算、钱包、结算及自动履约函数不参与新流程。既有旧表保留，旧开关保持关闭。
- `nowpayments-stage5.mjs` 仅实现官方沙盒查询及官方排序 JSON/HMAC-SHA512 验签辅助；创建请求明确拒绝，直到实际商户沙盒验证直接 USDT 定价、最低金额、费用、有效期与订单关联。没有虚构 NOWPayments 接口，不使用旧 USD 换算替代 USDT 快照。
- 模拟适配器只在 `tests/helpers`，不打包生产 Edge；其 HMAC-SHA256/时间戳/nonce 是明确独立的测试协议，不代表 NOWPayments 协议。生产回调在读取、解析或入库前拒绝。

## 数据与交易约束

新增七个后端专用 RLS 表：`zb_payment_requests`、`zb_payment_request_keys`、`zb_token_transfers`、`zb_payment_callbacks`、`zb_payment_exceptions`、`zb_payment5_events`、`zb_payment_verified_events`。浏览器角色没有表权限或对应 RPC 执行权限。服务角色不具备历史删除权；幂等映射、状态历史及支付凭证事件不可修改。

请求复用阶段4订单快照（USDT 最小单位 10^-6 整数），支付期限不超过原订单30分钟期限。网络切换保留旧请求，不改价格、不重新计时；每个订单一个活动请求，按用户事务锁、幂等映射和唯一索引控制并发。地址要求逐请求独立；测试地址刻意为不可转账的 `TEST_ONLY_...`。

代币转账唯一键为环境+网络+交易哈希+事件索引，不以哈希代替每个转账事件。可信查询核验官方合约、执行结果、收款地址、精度、金额、区块、规范链与最终性。TRON 使用 solidity/solidified；Ethereum 使用 finalized 区块标签，不硬编未经核实的确认次数。只读链适配器不持有私钥或广播交易。

应付、链上金额、服务商确认毛额、商户手续费和结算净额独立存储。足额以已核验毛额判断；手续费不误判成少付。多笔部分付款不自动相加；不足、超额、旧网络请求、过期或取消后到账、迟确认、重组及归属不明均保留证据进入人工核对，不自动退款、变余额或授权。

支付成功凭证事件唯一关联订单/请求及已最终确认的转账，留待第六阶段使用。后续消费前必须再次检查请求当前状态、规范链和最终性，不能仅凭历史事件存在授予权益。订单视图显示“已核验到账/等待后续处理”或“支付异常待核对”，底层订单不会标记业务已完成；核验后阻止普通取消和到期任务错误覆盖。

## 隔离测试与补偿

`npm ci`、`npm test`、`npm run test:orders:concurrency`、`npm run test:payments:concurrency`；完整课程私有导出用 `npm run audit:courses -- <仓库外私有导出>`。测试使用独立 PGlite 或本机临时 PostgreSQL17.12、12个真实连接，合成账户和课程，不连接正式项目。

测试数据库必须在迁移安装环境锁之前标识 `deployment_environment=isolated_test`、`mode=isolated_test`、`provider=isolated_mock`。不得将现有生产项目切为测试，不得把模拟入口部署正式环境。

支付查询每请求最少间隔15秒，创建/查询入口按用户12次/分钟，数据库限制每用户20次请求/小时。回调先持久入队，唯一事件防重；每批10条、SKIP LOCKED、2分钟租约，失败指数重试（15秒至1小时）、12次后保留人工核对。隔离运行器通过 `service.drain()` 调度；尚未配置正式后台任务，因为生产处理关闭。未知分配结果先查询原请求，不盲目重新分配地址。

管理员仅能查询请求/交易/脱敏回调、记异常说明及受限重新核验；无直接标记到账、资金操作或授权按钮。生产没有测试订单，无正式支付记录时显示真实空状态。

## 开关及回滚

生产 `payments_stage5` 的 `mode=off`，环境身份不可改。数据库还阻止开启旧 `usdt_finance` 与阶段4订单支付开关。应用生产入口无测试适配器或 live 开启分支。第八阶段需新的受审迁移及部署才能解除，不接受客户端环境参数。

关闭服务（可信管理连接）：

```sql
begin;
update public.zb_settings set value=jsonb_set(value,'{mode}','"off"') where key='payments_stage5';
update public.zb_settings set value=jsonb_set(jsonb_set(value,'{enabled}','false'),'{payments_enabled}','false') where key='orders_stage4';
update public.zb_settings set value=jsonb_set(jsonb_set(value,'{enabled}','false'),'{merchant_verified}','false') where key='usdt_finance';
commit;
```

前端回滚到 `backup/before-payments-stage5-20261202-pages`（9322c9015b6bfe29ef8dfe080551e38783c17bf3），重新部署 GitHub Pages；源码基线 `backup/before-payments-stage5-20261202-main`（98daf5a889d88f360dc4da0c54ff627443d12bb7），用 revert 保留审计历史。保留新增表与关闭接口，不删除支付证据、不覆盖用户课程数据。

如必须恢复阶段4函数，先确认新接口关闭、`zb_payment_verified_events` 数量为0，再由管理员在事务内从私有 `zb_release_snapshots` 的 `before-payments-stage5-20261202` 取出 `order4_command_definition`、`order4_view_definition`、`order4_expire_definition` 并执行。可先移除 `zb_payment5_order_guard`、`zb_payment5_order_sync` 两个订单触发器，仍保留七张历史表与生产关闭配置。存在付款凭证时禁止此类回退，应采用前向修复。迁移已保存原函数定义，无需恢复整库。

## NOWPayments 启用前所需核验

官方条款、实际经营主体地区及业务许可、商户/KYB、沙盒 API/IPN 配置、USDT 直接价格快照、两网络可用性、动态最低金额、商户费与结算规则、服务商有效期与订单期限、正式回调重放策略、可信链节点/最终性、异常核对职责，均需实际验证后单独验收。请勿在聊天或仓库提交 API/IPN 密钥。

官方资料（2026-12-02核验）：

- https://tether.to/en/supported-protocols/
- https://developers.tron.network/docs/confirmation-semantics
- https://developers.tron.network/docs/tron-protocol-transaction
- https://ethereum.org/developers/docs/consensus-mechanisms/pos/gasper/
- https://nowpayments.io/api
- https://nowpayments.io/doc/fd-tos.pdf?v=1.3
- https://nowpayments.zendesk.com/hc/en-us/articles/21395546303389-IPN-and-how-to-setup
- https://sandbox.nowpayments.io/help/payments

当前条款列有英国等地区的居民/公民限制；实际经营主体与适用资格尚未提供或确认，不据个人住址推定企业资格。数字金融教育商品是否接受、最低金额及具体费率须商户审核和实测。不同官方产品页面费用描述不完全一致，不将网页概览费率写死为结算依据。
