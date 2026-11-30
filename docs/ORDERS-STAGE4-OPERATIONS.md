# 第四阶段订单系统操作边界

生产订单创建和全部付款保持关闭。不要在第四阶段将 `orders_stage4.enabled` 改为 true。客户端按钮不是安全边界，数据库命令每次创建均独立检查服务端开关。现有 `zb_products.active=false` 属于旧支付关闭状态，不能为测试订单而启用。

独立接口 `order-management` 只接受 config/create/list/get/cancel/admin_list/admin_get/admin_cancel/admin_cancel_product。身份来自 Auth 验证后的用户和真实 session_id；管理员角色重新在数据库核对。浏览器无订单表读写权限、无相关 SQL RPC 执行权限。接口通过明确字段输出自身订单，禁止客户端价格、账户、时间和支付状态参数。所有私人响应为 `private, no-store`。

订单沿用 `zb_orders`，新订单标记 order_system_version=4，采用 USDT 的百万分之一整数单位。商品价格、版本、权益范围、会员天数和条款版本在创建事务内锁定。单讲仅发布后的付费讲次，整套覆盖指定系列规划30讲及后续更新，会员仅30天。阶段4订单约束禁止付款、退款和自动授权字段。

订单编号为 WX- 加24位随机十六进制字符，内部独立 UUID；两者都不能替代身份认证。同用户/商品唯一待支付索引、按用户事务锁和幂等请求映射共同防重。不同请求标识复用同一待支付订单；已绑定的标识永久返回其原订单，不恢复取消或过期订单。

30分钟期限由数据库 clock_timestamp() 确定。用户列表/查询/取消/创建时幂等物化到期状态；管理员列表即使尚未物化也返回有效的过期状态。没有新增定时任务或收费基础设施。前端用服务端剩余秒数与 performance.now() 显示倒计时；到期需重新核验服务端，设备时间不能延长期限。数据库触发器阻止旧业务函数改写新订单价格、快照、期限或进入支付状态。

`zb_order_events` 与 `zb_order_requests` 为仅追加记录。显式收紧 service_role 默认授权；浏览器完全无权限，服务角色也没有 UPDATE/DELETE；触发器进一步禁止改写历史。

管理员查询限定每页50条，可按编号、用户、有效状态检索。admin_cancel 要求3至300字原因，写状态事件及 zb_audit。紧急停用商品后可由经过管理员身份与会话验证的 admin_cancel_product 取消该SKU待支付订单并写审计；不修改金额、不删除历史、不确认支付。

## 测试

运行 `npm ci && npm test`，再单独运行 `npm run test:orders:concurrency`。后者使用 embedded-postgres 17.12，在本机临时目录启动仅监听本地回环的独立PostgreSQL，使用12个真实连接并发请求。所有测试身份、历史授权和价格变化仅在独立数据库内生成；不会连接生产项目。内存PGlite测试不冒充真实多连接并发测试。测试通过后销毁临时集群。

`npm run audit:courses -- <位于公开仓库外的完整课程导出>` 检查全部课程。不要把课程导出、真实用户数据、令牌或私有教学模型提交到公开仓库。

## 回滚

1. 服务端保持关闭，可由可信数据库管理连接执行：

```sql
update public.zb_settings
set value=jsonb_set(jsonb_set(value,'{enabled}','false'),'{payments_enabled}','false')
where key='orders_stage4';
```

2. 前端回滚：将 gh-pages 分支恢复到 `backup/before-orders-stage4-20261130-pages`（d2c0e704797bbf79a9e9185f3c887892291c9408），使用 GitHub Pages 重新部署并确认成功。主分支改动如需撤回，用本阶段提交的 revert 提交，保留历史。
3. 可保留两次非破坏性数据库扩展和关闭的 order-management 接口；它们不改变课程、价格或已有授权，回滚前端即可移除入口。不直接删除订单/历史表，不恢复包含用户业务数据的旧快照，不覆盖前三阶段数据库。
4. 私有 `zb_release_snapshots` 中 `before-orders-stage4-20261130` 记录原约束及订单数量。若未来需要完全移除结构，先由数据库管理员验证没有任何版本4订单及引用记录，再独立编写反向迁移；不在本阶段提供可能误删历史的通用 DROP 脚本。

## 后续状态扩展

本阶段版本4仅允许 pending/cancelled/expired。未来支付确认中、成功、完成、支付差额异常、退款等状态须由后续阶段专门迁移扩展约束、可信转移逻辑、幂等审计及经过验证的支付凭证。不能只添加前端状态文字或普通管理员按钮。第五阶段需先独立验收支付配置及链上验证；第六阶段再建立支付与课程/会员授权关联。本阶段不实现这些逻辑。
