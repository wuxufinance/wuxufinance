# 戊戌USDT、余额与会员开发发布报告

2026年11月29日（伦敦）。已完成实际代码、数据库迁移、后端部署、测试及可用页面发布。**真实收款保持关闭；本报告不宣称真实收款、商户沙盒整条验收或第三方安全认证已经完成。**

## 版本与部署证据

| 项目 | 已核实结果 |
| --- | --- |
| 正式网站 | https://wuxufinance.github.io/wuxufinance/ |
| 应用源码 | [8618c35da507bf7a5715f72420d926248d3c7c91](https://github.com/wuxufinance/wuxufinance/commit/8618c35da507bf7a5715f72420d926248d3c7c91)，118个文件新增或修改 |
| 源码CI | [46294526728](https://github.com/wuxufinance/wuxufinance/actions/runs/46294526728)，成功 |
| GitHub Pages | [0a9d7f59778c0e85a376a4c5d19d2a0bd553ede0](https://github.com/wuxufinance/wuxufinance/commit/0a9d7f59778c0e85a376a4c5d19d2a0bd553ede0) |
| Pages部署 | [46294610964](https://github.com/wuxufinance/wuxufinance/actions/runs/46294610964)，成功 |
| 线上文件 | 115/115个静态发布文件逐字节一致；`source-commit.txt`指向应用源码；原Google验证文件保留 |
| API | `finance-api` v17 ACTIVE，20个部署源文件逐一与源码一致 |
| 商户回调 | `payment-webhook` v2 ACTIVE，4个部署源文件逐一一致 |
| 私有对账 | `finance-reconcile` v1 ACTIVE，5个部署源文件逐一一致；未配置时返回503 |
| 数据库 | 两项增量迁移成功，详见运行手册；每分钟维护任务实际执行成功 |

本报告通过后续文档提交保存，不改变上述应用版本和已验收的Pages版本。

**实际可用IPN地址：** https://rplkepzclatvshvzjejz.supabase.co/functions/v1/payment-webhook

GET健康检查返回200，`mode=signature-and-durable-queue`、`live_payments=false`；POST无签名和伪造签名均返回401。合法签名通知会持久化排队，通知接收本身不能开通课程或充值。

## 实际完成功能

- 仅USDT-TRC20及Ethereum主网USDT-ERC20，默认推荐TRC20；后台和前端同时限定网络。
- 真实后端USD余额、不可修改的平衡账本、USDT付款单、条款确认、交易核销、课程购买授权、会员周期及主动余额续费数据结构。
- 后端流程支持充值、USDT直接购买课程/会员、USD余额购买课程/会员；真实收款开关关闭时全部拒绝创建付款或扣款。
- 余额、课程购买、会员、付款记录页面及管理员商品/价格/范围/周期管理；正式价格没有擅自填入。未开放时不显示可付款地址、二维码、充值或购买按钮。
- 开放后付款单显示唯一编号、USD金额、应付USDT、网络、专属收款地址与二维码、期限与倒计时、TXID、确认状态、付款状态及到账时间；过期后隐藏付款地址与二维码。二维码仅编码地址，旁边明确要求核对USDT、网络和数量。
- 充值、课程、会员与续费确认展示“加密货币支付不可退款”，保留适用法律和平台确认异常的例外。条款必须主动勾选，后端保存版本、用途和价格/范围快照。会员不默认续费，单独开启需再次验证当前密码。
- SHA-512 HMAC验签、商户服务器状态再查询、TRON与Ethereum独立官方USDT主网最终性验证、唯一交易核销及事务入账；重复事件/通知/请求不重复记账或发放权限。
- 用户只能读取自己财务数据；普通用户不能修改价格、权限或账本。新增九张财务表启用RLS并撤销浏览器直接访问，特权RPC仅供可信后端调用。
- 余额不足暂停续费，不追扣暂停期间；套餐变化要求重新确认；用户关闭续费保留已付费期限。原手动授权、内部免费授权及其他有效来源相互独立。
- 支付政策、隐私和用户协议更新，沿用提供的联系邮箱；旧课程日期、课程URL、SEO结构、工具、测试、工作簿和学习记录保留。

首次管理员仍使用现有安全初始化及管理员账户，没有默认密码或首用户自动提权。内部免费授权和人工开通继续在后台“课程授权”按核对后的真实用户ID、范围、是否含未来内容及期限执行，不记为已付款。具体操作参见[账户运行手册](ACCOUNTS-V2-OPERATIONS.md)。

## 文件与数据库变更

完整逐文件差异见应用源码提交。核心文件如下，其余HTML主要为资源版本与支付政策链接更新。

| 文件 | 变更 |
| --- | --- |
| `server/usdt-schema.sql` | 新财务表、约束、RLS及原商品/订单扩展 |
| `server/usdt-accounting.sql` | 平衡分录、原子核销、购买授权和续费 |
| `server/usdt-command.sql` | 会话/身份绑定、个人与管理员财务命令 |
| `server/usdt-nowpayments.sql` | 商户预留/绑定、持久化IPN队列、领取与重试 |
| `server/usdt-maintenance-cron.sql` | 维护定时任务及关闭模式保护 |
| `server/usdt-chain.mjs`、`nowpayments.mjs`、`usdt-api.mjs` | 独立链上验证、商户验签/查询及后端处理 |
| `server/payment-webhook-index.ts`、`reconcile-index.ts`、`index.ts`、`api.mjs` | 三个实际部署入口与认证后分发 |
| `server/account-auth.mjs`、`dist/auth-ui.js` | 对齐更新后的账户政策版本，不改密码或邮件行为 |
| `dist/finance-center.js`、`finance-admin.js`、`account-center.js`、`admin.js`、`access.css` | 余额、订阅、付款和管理员界面及响应式表单 |
| `content/payment-policy.mjs`、`account-policies.mjs` | 支付与隐私政策及当前关闭状态 |
| `scripts/build-public.mjs`、`verify-public.mjs`、`dist/payment-policy/index.html` | 构建、许可证、公开包边界及SEO页面 |
| `tests/usdt.test.mjs`、`usdt-chain.test.mjs` | 隔离数据库、商户及双链安全检查 |
| `package.json`、`package-lock.json`、`dist/vendor/qrcode*` | 固定二维码依赖2.0.4及许可证 |
| `README.md`、`docs/USDT-OPERATIONS.md` | 实际状态、操作、配置、限制及恢复方法 |

复用`zb_products`、`zb_orders`、`zb_entitlements`等原表，新增`zb_payment_consents`、`zb_wallets`、`zb_wallet_journals`、`zb_wallet_entries`、`zb_crypto_addresses`、`zb_crypto_invoices`、`zb_chain_settlements`、`zb_memberships`、`zb_payment_ipn_queue`。生产迁移为`20261129175722`和`20261129180243`，没有清空或覆盖原数据库。

## 实际验证结果

| 检查 | 结果及边界 |
| --- | --- |
| 安装、构建、完整测试、GitHub CI | 通过 |
| 新资金/授权/IPN集成 | 67项隔离Postgres检查通过；虚拟支付从未写入生产 |
| 双链协议 | 22项检查通过，含假币、错地址/金额/网络、失败交易、未最终确认、重组区块及时间窗 |
| 原账户、商业权限回归 | 122项账户及46项权限/订单检查通过，其他原数学、课程及工具测试通过 |
| 真实Supabase Auth/API | 17项通过：注册、密码登录、本人零余额、关闭收款、非法网络、普通用户管理拒绝、直接表/RPC拒绝、退出及旧令牌失效；只使用自建临时测试账户并按确切ID清理 |
| 生产RLS/ACL | 九张新表RLS启用；anon/authenticated无直接读写；财务/商户特权RPC不可直接执行；真实已登录REST/RPC返回403 |
| 生产HTTP | 回调GET200；未签名/伪造签名401；游客余额401；未配置对账503 |
| 真实主网只读 | TRC20与ERC20各用一笔真实历史USDT交易验证solidified/finalized及官方合约；没有转账、充值或账本入账，不能作为商户付款验收 |
| 原43讲全文 | 818单元、1106表格、1394公式、186工具引用，审计无问题；正文及访问配置与备份完全一致 |
| 原学习与权限 | 学习记录、原授权、账户身份/角色与备份一致；正常访问时间允许更新；临时账户已清理 |
| 原工具及排版 | 浏览器检查个人财富课程表格、银行课程三行公式完整渲染、计算器改值重算及空输入错误提示；375与768布局无页面横向溢出 |
| 财务界面 | 桌面、手机、平板检查关闭状态、空余额/记录/会员、无预设售价、中文系列范围及当前密码绑定正确 |
| SEO | 67页、67个独立标题和简介、3162条站内链接、67条sitemap、24个静态数学表达式，问题0 |
| 线上发布 | 首页及支付政策页面浏览器打开正常；115/115发布文件内容一致，无网站自身脚本错误；保留Google验证文件 |
| 最终生产账务状态 | 商品0、订单0、付款单0、账本0、核销0；`enabled=false`、`merchant_verified=false`；未接收真实资金 |

Supabase健康检查无告警；安全检查的28条无RLS策略INFO对应刻意仅供服务端访问的表，真实权限拒绝已验证。已有泄漏密码检测未启用WARN保留：[官方配置说明](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)。性能检查仍有INFO级外键索引建议及新索引尚未使用记录。没有把这些结果描述为全面安全认证。

## 尚未完成及原因

1. 正式收款未开放：没有用户批准的正式商品/会员价格、充值上下限及完整商户验收。
2. 没有声称NOWPayments真实商户沙盒完整流程已经通过：尚无独立沙盒凭据/配置，未实际完成商户创建付款、签名通知、查询、两网到账/异常及重复投递的整条验收。当前结果来自隔离测试、生产拒绝测试和真实历史链上只读核验。
3. `finance-reconcile`已部署但专用私有密钥及受控周期调度尚未配置；正式启用前必须补齐，确保异步确认和持久化回调失败可持续重试。
4. TronGrid无密钥的历史事件查询曾遇限流，正式使用前要配置合适的只读RPC/API容量并完成负载和告警检查。
5. 不提供自动链上退款、提现或用户间余额转账；异常及适用退款要求由运营方核验后人工处理。商户退款通知进入人工审查，不自动删除其他授权。
6. 没有新增找回密码、邮件验证或其他币种入口。未配置的功能没有标记为正式可付款功能。

## 备份、恢复和后续

发布前已建`backup/before-usdt-20261129-main`及`backup/before-usdt-20261129-pages`备份分支；数据库私有快照为`before_crypto_usdt_20261129`。发生问题先暂停数据库收款与续费、保持Edge开关关闭，再用备份内容创建恢复提交；不删除新增账本，不整体覆盖用户学习记录，不改写Git历史。

商户、价格、沙盒、对账调度和RPC容量配置方法及实际回退顺序均在[USDT运行手册](USDT-OPERATIONS.md)。账户初始化、内部免费授权、手动开通方法和旧课程迁移注意事项继续参见[账户运行手册](ACCOUNTS-V2-OPERATIONS.md)。
