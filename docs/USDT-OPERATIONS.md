# USDT、账户余额与会员运行手册

本版日期：2026年11月29日（伦敦）。真实收款关闭；本文件不代表正式商户验收或真实资金测试通过。原账户、课程与内部免费授权操作继续参见[账户运行手册](ACCOUNTS-V2-OPERATIONS.md)。

## 当前部署与入口

- 网站：https://wuxufinance.github.io/wuxufinance/
- 学习中心余额：`learn/#/account/wallet`；会员：`learn/#/account/memberships`；付款记录：`learn/#/account/orders`。
- 管理后台：`admin.html` → 支付与会员。沿用已有管理员，不建立默认管理员或密码。
- NOWPayments IPN：https://rplkepzclatvshvzjejz.supabase.co/functions/v1/payment-webhook
- 受私有密钥保护的后台对账入口：`https://rplkepzclatvshvzjejz.supabase.co/functions/v1/finance-reconcile`。它不是商户IPN地址，也不是浏览器公开接口。
- 支付说明：https://wuxufinance.github.io/wuxufinance/payment-policy/

## 已实现的边界

只接受USDT-TRC20（默认推荐）和Ethereum主网USDT-ERC20。后台白名单、商户币种代码、官方代币合约与主网身份均分别验证；不接受BEP20、测试网或其他币种。站点不持有用户钱包私钥，不创建链上转出、提现或用户间转账。

USD余额以整数美分记账，USDT数量以六位小数的整数原子单位核验。订单冻结价格版本、课程范围、是否包含未来内容、期限与支付条款确认；不把USDT恒等于USD，按订单报价结算。没有预填正式售价，也没有批量修改免费课程。

充值、直接购买课程或会员、余额购买、单独主动授权的余额续费分别处理。手动开通与内部免费授权沿用独立授权来源，不生成已付款订单。只有后端验证后才能增加余额或发放购买授权；客户端余额、截图、支付成功页和任意TXID参数都不是凭据。

## 验签、链上核验与防重

`payment-webhook`关闭平台JWT校验，因为商户不持有Supabase JWT；它自行校验`x-nowpayments-sig`的SHA-512 HMAC，递归排序JSON，限制请求体与字段。无签名、错误签名、错误网络/币种均拒绝。密钥只从Edge环境读取。

合法通知先持久化至`zb_payment_ipn_queue`，只表示已接收，不表示到账。队列按事件摘要去重，记录投递次数，使用领取锁和退避重试。后台重新向NOWPayments查询payment，核对订单ID、金额、网络、地址、支付数量及`finished`状态，再用独立只读RPC验证真实USDT入账、收款地址、金额、主网、规范区块、最终确认和订单时间窗。TRON使用solidified区块；Ethereum使用finalized区块。少付、多付、晚付、错误币种、未最终确认及异常退款不会自动当作成功入账。

一笔链上交易只能核销一次。核销、不可改写账本、平衡分录、余额更新、订单状态和购买授权在数据库事务内完成；唯一约束、事务锁及请求键防止并发重复处理。余额购买重试沿用同一次表单的请求键。

会员购买不默认开启续费。开启必须再次核验当前密码并单独同意条款；可关闭且保留已付费期间。余额不足时暂停，不追扣暂停期；套餐版本或价格变更时要求重新确认。续费使用原始日期锚点处理月末，不按重复回调叠加期限。

## 管理操作

1. 使用已有管理员登录后台，进入“支付与会员”。普通注册用户不能访问管理API。
2. 配置课程或会员名称、USD价格、单讲/系列/课程包/全站范围、未来新增课程是否包含及期限；会员另设周期。价格留空可保存未上架配置；无价格不能上架。保存要求管理员重新验证当前密码并记录审计。
3. “课程访问”继续独立决定公开、登录免费或指定授权，配置商品不会自动改变课程访问类型。
4. 内部免费及其他人工开通仍在“课程授权”按真实用户ID操作；不会记为付款。
5. “暂停收款与续费”关闭数据库开关。关闭后用户不会看到可转账的地址、二维码、充值或购买按钮，也不会新增续费扣款；用户仍可查看记录并关闭原续费授权。
6. 本阶段不提供自动退款；商户退款通知进入人工核查，不从其他内部或手动授权中扣除权限。适用法律要求或平台确认的异常，先核验记录并人工处理，不以“不可退款”排除法定权利。

## 服务端配置与正式启用前必做

不要在聊天、源代码、截图或前端填写密钥。已有`NOWPAYMENTS_API_KEY`、`NOWPAYMENTS_IPN_SECRET`由项目所有者存入Supabase Edge Secrets；本次没有读取或输出其值。沙盒需要独立的商户沙盒配置，不能把模拟回调当成真实收款。

| 配置 | 用途与当前约束 |
| --- | --- |
| `USDT_PAYMENTS_MODE` | 默认`off`；只有明确`live`才允许收款相关调用 |
| `USDT_MERCHANT_READY` | 默认关闭；必须完成实际商户核验才能设为`true` |
| `NOWPAYMENTS_ENV` | 当前代码默认`live`提供商地址，但上述开关仍关闭；`sandbox`凭据/回调不得发放生产余额或权限 |
| `USDT_RECONCILE_SECRET` | 对账任务专用、至少32字符的私有随机密钥；不得放入前端、仓库或公开定时任务命令 |
| `TRON_RPC_URL`、`TRONGRID_API_KEY` | 只读主网查询及容量保障；公网TronGrid历史事件查询可能限流，正式启用前要验证商户负载 |
| `ETHEREUM_RPC_URL` | 支持主网、receipt、规范区块与finalized的HTTPS只读RPC |
| 私有`zb_settings.usdt_finance` | 当前`enabled=false`、`merchant_verified=false`，充值上下限与正式价格尚未配置 |

在商户沙盒或独立测试环境完成两网创建订单→真实商户签名→查询状态→重复投递→最终到账/异常处理的整条验收之前，不要打开正式开关。自动化测试中的虚拟资金仅在隔离Postgres内，不注入生产账本。真实历史主网交易只用于只读验证，没有充值或付款。

正式配置需包括：所有者批准的商品/会员USD价格、充值上下限、商户收款配置、商户IPN地址、网络/费用及报价核对、沙盒凭据与完整测试结果、只读RPC容量及告警。完成后由所有者在私有后台核验商户，再有记录地启用数据库和Edge双重开关；本次没有执行启用。

`finance-reconcile`应由受控服务端调度器周期POST，`Authorization: Bearer <专用私有密钥>`；密钥必须从调度平台安全凭据存储加载。它重试持久化IPN、扫描待确认交易并运行维护。当前未配置该私有密钥及外部调度，因此正式对账重试调度仍是启用前待办。回调已配置Edge后台任务，但不能依赖回调后的单次运行替代周期对账。

数据库`wuxu-usdt-maintenance`每分钟执行维护，已实际验证任务成功。它仅处理过期订单和已主动同意的余额续费，数据库开关关闭时不扣款；不能读取Edge开关，因此运营暂停必须同时使用数据库暂停操作。它不代替链上查询任务。

NOWPayments创建订单先保留本地请求键，避免不确定网络错误后重复创建商户订单。若商户POST结果未知而本地停在`creating`，不得盲目重复创建或展示未核对地址；应在商户后台按订单ID查明结果，合法签名回调可绑定原订单，再由后端核验。无回调且无法查明的订单需要人工核对，不能伪造成功。

## 数据库迁移与文件

生产已执行迁移`20261129175722 usdt_wallet_memberships_and_verified_ipn_closed`，对应按顺序执行`server/usdt-schema.sql`、`usdt-accounting.sql`、`usdt-command.sql`、`usdt-nowpayments.sql`；以及`20261129180243 usdt_closed_mode_membership_maintenance_cron`，对应`usdt-maintenance-cron.sql`。这些为一次性增量迁移，不可在已有数据库盲目重复执行。

复用原`zb_products`、`zb_orders`、`zb_entitlements`、`zb_profiles`、课程与学习表，增加商品周期、订单核销与会员关联等列；新增余额、账本/分录、支付条款确认、专用地址、付款单、链上核销、会员和IPN队列表。新增九张表启用RLS，撤销浏览器角色读写，特权RPC仅供可信后端service_role执行；后端绑定真实Auth用户、应用会话、账户状态及管理员角色。

代码入口：`server/index.ts`、`payment-webhook-index.ts`、`reconcile-index.ts`；核心：`usdt-api.mjs`、`usdt-chain.mjs`、`nowpayments.mjs`。前端：`dist/finance-center.js`、`finance-admin.js`、`access.css`；政策：`content/payment-policy.mjs`、`account-policies.mjs`；测试：`tests/usdt.test.mjs`、`usdt-chain.test.mjs`。二维码库固定为`qrcode-generator@2.0.4`并保留MIT许可证。

## 验证与已知限制

完整测试集通过：新增67项隔离资金/权限/IPN检查及22项双链协议检查，原账户122项及原商业权限46项保持通过。生产真实Auth临时账户完成17项接口与权限检查，随后按确切ID清理；无测试付款、余额增加或商品价目写入生产。生产回调健康检查200；未签名和伪造签名401；游客余额401；正式对账关闭503。

43讲完整课程审计通过：818单元、1106表格、1394公式、186工具引用，无问题。67个静态SEO页面、67个独立标题和简介、3162条站内链接检查通过。正文、原访问配置、学习记录与授权和发布前快照逐项核对一致；没有改写Git历史或公开受限正文。

Supabase安全检查没有新增公开数据权限；28条“RLS启用但无策略”的INFO来自刻意不向浏览器开放的服务端表，并已用真实已登录REST/RPC验证拒绝。已有“泄漏密码检测未启用”WARN仍需所有者按套餐和服务配置评估：[官方说明](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)。性能检查仍有INFO级的外键索引建议及新索引未使用记录；健康检查无告警。本报告不是第三方安全审计证书。

## 备份与恢复

源代码备份分支`backup/before-usdt-20261129-main`指向`c36bfab99587251cf5c6cc4195da8a535acf99fa`；Pages备份分支`backup/before-usdt-20261129-pages`指向`1de6aae72fac88ad2fbbbc72482541a1560ee285`。数据库私有`zb_release_snapshots`保存`before_crypto_usdt_20261129`的课程、访问配置、原学习记录、资料、授权、商品/订单、函数及版本信息。

回退顺序：先在可信后台关闭数据库`enabled`并停用受控对账调度，保持Edge收款开关关闭；用备份版本内容创建新的前进提交恢复公开页面；如需回退API，将备份中的原源文件重新部署。新增财务表保留以便审计，不删账本、不清空用户数据，也不把原学习记录整体覆盖回旧快照。若已经有真实账务，先对账并采用后续修复迁移，不能直接删除迁移或重放旧余额。

本次没有进行已知不可恢复的Git历史改写。未来将已公开课程改为受限时，历史副本或缓存无法远程收回，仍需沿用原账户手册的安全迁移流程。
