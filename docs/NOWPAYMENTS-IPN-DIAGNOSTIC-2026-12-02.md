# NOWPayments 无转账初始IPN诊断

旧沙盒据用户转述客服已停用。本次使用客服推荐的Integrations流程验证初始回调，不启用正式交易，不冒充真实到账验证。参考客服提供指南：https://nowpayments-interactive-guide.netlify.app/ 。

独立接口：`https://rplkepzclatvshvzjejz.supabase.co/functions/v1/nowpayments-ipn-diagnostic`。

- 仅HMAC-SHA512规范排序JSON签名有效的USDT-TRC20/USDT-ERC20通知；当前只接受waiting与无已知付款金额的expired。
- 服务端复用已有NOWPAYMENTS_IPN_SECRET，仅检查配置存在，不读取/展示其值，不重新生成商户密钥。
- 拒绝付款确认/完成/少付/退款等业务状态；任何已提供的实际到账字段非零也拒绝。
- 不连接数据库、不访问订单或授权逻辑、不创建支付请求、不返回收款地址、不做资金验证。正式订单/支付/授权开关不变。
- 回调只打印状态与规范消息SHA256指纹，用于确认签名和投递；不记录原文、签名、地址、商户/订单/支付ID、邮箱或密钥。重复投递的指纹相同且没有金融副作用，不声称为持久化去重账务。
- 单次消息最多32768字节；缺失/错误签名401；未配置密钥503；非初始状态409；不支持币种422。
- 仅在Payments API 2的诊断流程或单笔诊断请求中指定此URL，不替换已有Active集成或全局正式回调，不修改API 1。
- 旧payment-webhook仍保留，初始健康检查live_payments=false；旧USD/UUID事件结构不作为阶段4 USDT订单结算依据。

本地22项诊断检查通过。生产GET与伪签名拒绝检查不等于NOWPayments真实签名回调通过；需用户在商户测试集成中发起无需转账的初始通知后，检查服务商投递响应和诊断日志。

未进行主网转账或新增商业授权。商户密钥匹配、真实初始回调及USDT精确创建参数待实际集成验证；真实到账及自动授权未验证，继续关闭。

回滚：从诊断集成中撤下此专用URL并停止测试即可；新接口不修改业务数据，旧正式回调和关闭开关不变。需要完全停用时删除新Edge Function，不删除任何原业务函数或业务数据。

实际部署：nowpayments-ipn-diagnostic v1；GET200显示signature_configured=true，仅说明服务器已有IPN密钥，是否与当前商户一致仍待真实回调。伪签名POST401；生产订单、支付请求、购买、旧回调队列均0，正式订单false、支付off、授权off。
