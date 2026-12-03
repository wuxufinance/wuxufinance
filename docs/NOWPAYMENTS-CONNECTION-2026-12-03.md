# NOWPayments真实商户API连接记录

2026-12-03。用户要求接入真实支付、不要新增管理员二级验证。本次未新增、移除或绕过现有身份认证；未启用新的MFA流程。

## 实际通过

- 已部署只读服务`nowpayments-connection` v1。
- 服务端读取既有`NOWPAYMENTS_API_KEY`及`NOWPAYMENTS_IPN_SECRET`，不读取或输出密钥值，不要求用户在聊天发送凭证。
- 实际调用官方主网API `GET https://api.nowpayments.io/v1/merchant/coins`，2026-12-03T13:40:49.077Z返回成功；部署接口HTTP200，`connected=true`，两个配置存在标记均为true。
- 这是实际商户API请求，不是模拟调用；不等于地区准入、付款创建、到账或课程授权已验证。
- 只返回连接成功/错误代码，绝不返回商户币种配置原文、私人交易、地址或API响应详情。
- 数据库全局频率上限4次/分钟、实例缓存60秒、同实例并发合并、第三方请求12秒超时；仅GET允许，参数及所有写操作拒绝。
- 13项隔离测试通过，包含缺密钥、频率限制、并发、错误认证、敏感数据投影和写操作拒绝。

## 尚未接通的真实付款流程

目前`payment5-index.ts`仍加载`UnconfiguredPaymentAdapter`，`payment-service.mjs`及数据库创建/验证路径明确仅允许隔离测试。原`nowpayments.mjs`旧付款创建使用USD报价，不能拿USDT正式价格当作USD价格使用。实际收款上线需要开发并核验精确USDT订单快照与服务商应付金额的一致性、主网链上证据及完整授权流程，不能只改开关。

当前正式订单、支付及自动授权均继续关闭。本次未创建NOWPayments付款/正式订单，未展示收款地址，未转账，未产生商业授权。商户API连接成功不能写成“用户已能真实付款”。

此前验收中其余未完成项未因本次只读连接自动变为已通过；MFA方案按用户最新要求不新增。实际转账及费用仍需具体金额方案单独确认。

## 发布与回滚

新增：`server/nowpayments-connection.mjs`、`server/nowpayments-connection-index.ts`、`tests/nowpayments-connection.test.mjs`，以及本记录；`package.json`增加此项回归。

Edge源码SHA256：`3cb93f101289da175c6f368fac0483dc741e2d4e0c40ea52cac2a0b34332f175`。

无需改生产数据库或用户端静态文件。若停用连接检查，只需停用该独立Edge Function；现有商品、订单、课程、回调及权益接口均不受影响。代码可普通revert本次提交，无需恢复数据库。

官方依据：https://nowpayments.zendesk.com/hc/en-us/articles/21345824322717-API-and-endpoint-description （GET merchant/coins，x-api-key）。
