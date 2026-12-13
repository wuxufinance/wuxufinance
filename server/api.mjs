import {usdtFinance,financeActions} from './usdt-api.mjs';
import {accountAuth} from './account-auth.mjs';
import {accountActions,validateAccount} from './account-validation.mjs';
import {validateCourse,sanitizeState,preserveHiddenState} from './validation.mjs';
import {commerceActions,validateCommerce} from './commerce-validation.mjs';
const messages={AUTH_REQUIRED:'请先登录。',SESSION_EXPIRED:'登录已过期，请重新登录。',ACCOUNT_RESTRICTED:'账号正在等待审核或已暂停。',DEVICE_RESTRICTED:'此浏览器尚未获得授权，或授权已被撤销。',ADMIN_REQUIRED:'只有管理员可以执行此操作。',DEVICE_LIMIT:'已达到此账号的设备数量上限，请先撤销其他设备。',KEEP_OWN_ACCESS:'请保留当前管理员账号与浏览器的访问权限。',REVOKE_EXTRA_DEVICES:'请先撤销多余设备，再降低数量上限。',COURSE_UPDATED:'课程已更新，请刷新后再操作。',QUIZ_INCOMPLETE:'请完成所有题目后提交。',SETUP_INVALID:'管理员开通链接无效或已经使用。',SETUP_BUSY:'管理员开通正在处理，请稍后重试。',COURSE_NOT_FOUND:'课程不存在或尚未发布。'};
Object.assign(messages,{COURSE_ACCESS_REQUIRED:'本课程需要有效授权，请查看课程介绍和个人学习中心的权限状态。',PRODUCT_NOT_AVAILABLE:'商品尚未定价或暂未开售。',PRODUCT_UPDATED:'商品已更新，请刷新确认范围与价格。',ORDER_NOT_FOUND:'订单不存在。',ORDER_STATE:'订单状态已变化，请刷新后再操作。',ORDER_RATE_LIMIT:'创建订单过于频繁，请稍后再试。',CONFIRMATION_REQUIRED:'请填写已核实的凭证与操作记录。',INVALID_SCOPE:'课程授权范围无效。',INVALID_EXPIRY:'请填写有效的到期或延期时间。',INVALID_GRANT:'授权不存在、已撤销或不允许此操作。',INVALID_PREVIEW:'试听单元不属于该课程。',INVALID_ACCESS:'课程访问配置无效。',USER_NOT_FOUND:'未找到该已注册用户。',FILE_NOT_AVAILABLE:'配套文件暂时不可用。'});

Object.assign(messages,{CAPTCHA_INVALID:'图形验证码不正确、已使用或已过期，请换一张重试。',AUTH_RATE_LIMIT:'请求过于频繁，请稍后再试。',INVALID_REGISTRATION:'请检查昵称、邮箱与密码；密码至少12个字符，两次输入需一致。',AGREEMENT_REQUIRED:'请阅读并确认当前用户协议和隐私政策。',EMAIL_UNAVAILABLE:'该邮箱无法注册，请尝试登录或使用其他邮箱。',AUTH_UNAVAILABLE:'账户服务暂时不可用，请稍后重试。',INVALID_CREDENTIALS:'邮箱或密码不正确。',REAUTH_FAILED:'当前密码验证失败。',REAUTH_REQUIRED:'请重新验证当前密码。',INVALID_NEW_PASSWORD:'新密码至少12个字符、两次输入一致，且应与当前密码不同。',FEATURE_DISABLED:'本阶段未开放此功能。'});
Object.assign(messages,{PAYMENTS_NOT_CONFIGURED:'商户及收款配置尚未完成，暂不接受真实资金。',CONSENT_REQUIRED:'请主动勾选并同意当前加密货币支付条款。',INVALID_NETWORK:'仅支持USDT-TRC20与Ethereum主网USDT-ERC20。',INVALID_TXID:'交易哈希格式不正确。',INVOICE_NOT_FOUND:'未找到你的付款订单。',INVOICE_STATE:'订单状态已改变，请刷新核对。',INVALID_FINANCE_REQUEST:'请检查付款或商品信息。',INVALID_AMOUNT:'金额格式或范围无效。',INVALID_TOPUP_AMOUNT:'充值金额不在后台配置的范围内。',QUOTE_UNAVAILABLE:'目前没有有效的商户报价，不能建立付款单。',NO_RECEIVING_ADDRESS:'暂时没有可用的专属收款地址。',CHAIN_UNAVAILABLE:'链上确认服务暂不可用。',RPC_UNAVAILABLE:'链上查询暂未完成，请稍后核验原交易，请勿重复付款。',WRONG_CHAIN:'节点网络核验未通过，不能收款。',INSUFFICIENT_BALANCE:'可用余额不足，未扣款。',IDEMPOTENCY_CONFLICT:'重复请求的订单信息不同，请刷新。',INVALID_ADDRESS:'收款地址格式或校验和无效。',INVALID_FINANCE_CONFIG:'请填写有效的商户报价、金额范围与期限。',INVALID_PRODUCT_KIND:'商品类型无效。',INVALID_PERIOD:'订阅周期无效。',INVALID_MEMBERSHIP:'未找到你的会员订阅。',PLAN_CHANGED:'套餐已发生变化，需要重新确认。',TRANSACTION_ALREADY_USED:'该链上交易已核销，不能重复入账。'});
Object.assign(messages,{PROVIDER_NOT_CONFIGURED:'支付商户尚未完成配置。',PROVIDER_UNAVAILABLE:'支付报价或查询暂未完成，请勿重复付款。',PROVIDER_ORDER_MISMATCH:'商户订单信息核验未通过，已暂停处理。',PROVIDER_QUOTE_MISMATCH:'订单报价不匹配，已暂停处理。',PROVIDER_ADDRESS_MISMATCH:'收款地址核验未通过，已暂停处理。',UNSAFE_REUSED_ADDRESS:'无法安全分配收款地址，请联系客服。'});
messages.DELETE_LINKED_ACCOUNT='该账户存在需保留的关联记录，不能永久删除；请使用禁用账户。';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createHandler({url,key,allowedOrigins,fetcher=fetch,captchaFactory,financeSettings={}}){
  const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
  async function remote(path,body,customHeaders){
    const response=await fetcher(url+path,{method:body===undefined?'GET':'POST',headers:customHeaders||headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
    let data;try{data=await response.json();}catch{data={};}
    if(!response.ok){const err=new Error(data.message||data.msg||data.error_description||data.error||'REQUEST_FAILED');err.status=response.status;throw err;}
    return data;
  }
  const rpc=(name,data)=>remote('/rest/v1/rpc/'+name,data);
  const accounts=accountAuth({url,key,rpc,fetcher,captchaFactory});
  const finance=usdtFinance({rpc,fetcher,settings:financeSettings});
  const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(v=>v.toString(16).padStart(2,'0')).join('');
  return async function handler(req){
    const origin=req.headers.get('Origin'),cors={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-device-key','Access-Control-Allow-Methods':'POST,GET,OPTIONS'};
    if(origin&&allowedOrigins.includes(origin))cors['Access-Control-Allow-Origin']=origin;
    const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:cors});
    if(origin&&!allowedOrigins.includes(origin))return reply({error:'此访问来源未获许可。'},403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    try{
      if(req.method==='GET'){
        const query=new URL(req.url).searchParams,id=Number(query.get('id'));
        if(query.get('public')!=='course'||!Number.isInteger(id)||id<1||id>100000)return reply({error:'页面不存在。'},404);
        const course=await rpc('zb_course_view',{p_course:id,p_user:null});
        const series=['foundations','personal-wealth','global-macro'].includes(course.series)?course.series:'foundations',lesson=String(course.lesson||course.id).padStart(2,'0');
        return new Response(null,{status:302,headers:{...cors,Location:'https://wuxufinance.github.io/wuxufinance/courses/'+series+'/lesson-'+lesson+'/#public-reading'}});
      }
      if(req.method!=='POST')return reply({error:'请通过学习网站访问。'},405);
      const raw=await req.text();if(raw.length>1000000)return reply({error:'提交内容过大。'},413);
      let body;try{body=JSON.parse(raw);}catch{return reply({error:'请求格式无效。'},400);}
      if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'请求格式无效。'},400);
      const action=body.action;
      if(action==='auth_challenge')return reply(await accounts.challenge(req,body));
      if(action==='auth_register')return reply(await accounts.register(req,body));
      if(action==='auth_login')return reply(await accounts.login(req,body));
      if(action==='payment_notify'||action==='payment_webhook')return reply({error:'暂未配置支付渠道，不能通过通知开通课程。',code:'PAYMENTS_NOT_CONFIGURED'},503);
      if(action==='public_catalog')return reply(await rpc('zb_public_catalog',{}));
      if(action==='public_course'){
        if(!Number.isInteger(body.course_id)||body.course_id<1||body.course_id>100000)throw Error('课程编号无效。');
        return reply(await rpc('zb_course_view',{p_course:body.course_id,p_user:null}));
      }
      if(action==='setup_info'||action==='setup_admin'){
        if(typeof body.setup_key!=='string'||!/^[A-Za-z0-9_-]{40,100}$/.test(body.setup_key))throw new Error('SETUP_INVALID');
        const tokenHash=await hash(body.setup_key);
        const info=await rpc('zb_setup_claim',{p_hash:tokenHash,p_reserve:action==='setup_admin'});
        if(action==='setup_info')return reply({email:info.email});
        if(typeof body.password!=='string'||body.password.length<12||body.password.length>128)throw new Error('密码需要 12 至 128 个字符。');
        const name=typeof body.display_name==='string'?body.display_name.trim().slice(0,80):'管理员';
        let user;
        if(info.existing_user_id){
          const response=await fetcher(url+'/auth/v1/admin/users/'+info.existing_user_id,{method:'PUT',headers,body:JSON.stringify({password:body.password,email_confirm:true})});
          if(!response.ok)throw new Error('管理员账号开通失败，请稍后重试。');user=await response.json();
        }else user=await remote('/auth/v1/admin/users',{email:info.email,password:body.password,email_confirm:true});
        await rpc('zb_setup_finish',{p_hash:tokenHash,p_user:user.id||user.user?.id,p_name:name||'管理员'});
        return reply({ok:true,email:info.email});
      }
      const auth=req.headers.get('Authorization')||'';
      if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth))throw new Error('AUTH_REQUIRED');
      let user;try{user=await remote('/auth/v1/user',undefined,{...headers,Authorization:auth});}catch(error){if(error.status===401||error.status===403)throw Error('SESSION_EXPIRED');throw error;}
      if(!uuid.test(user.id)||user.is_anonymous||!user.email_confirmed_at)throw new Error('AUTH_REQUIRED');
      const token=auth.slice(7);let claims;
      try{claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{throw new Error('AUTH_REQUIRED');}
      if(!uuid.test(claims.session_id)||claims.sub!==user.id)throw new Error('SESSION_EXPIRED');
      const params={p_actor:user.id,p_session:claims.session_id,p_device:await hash('session:'+claims.session_id)};
      const command=(a,data={})=>rpc('zb_command',{...params,p_action:a,p_data:data});
      if(financeActions.has(action))return reply(await finance.handle(action,body,{user,session:claims.session_id,command,reauthenticate:work=>accounts.reauthAdmin(req,user,body.current_password,work)}));
      if(action==='auth_logout')return reply(await accounts.logout(req,user,token,claims.session_id));
      if(action==='auth_change_password'){await command('session_check');return reply(await accounts.changePassword(req,user,body));}
      if(['change_password','order_create','order_confirm','order_refund','order_close','device_update','email_delivery_update'].includes(action))throw Error('FEATURE_DISABLED');
      if(action==='user_delete'){
        if(!uuid.test(body.user_id)||body.user_id===user.id)throw Error('KEEP_OWN_ACCESS');
        await command('admin_check');
        return reply(await accounts.reauthAdmin(req,user,body.current_password,()=>rpc('zb_admin_delete_user',{...params,p_target:body.user_id})));
      }
      if(accountActions.has(action)){
        const data=validateAccount(action,body);
        if(action==='user_role_set'){await command('admin_check');return reply(await accounts.reauthAdmin(req,user,body.current_password,()=>command(action,data)));}
        return reply(await command(action,data));
      }
      if(action==='status')return reply(await command('status',{label:typeof body.label==='string'?body.label.slice(0,180):'浏览器'}));
      if(commerceActions.has(action))return reply(await command(action,validateCommerce(action,body)));
      if(action==='access_check'){if(!Number.isInteger(body.course_id)||body.course_id<1||body.course_id>100000)throw Error('课程编号无效。');return reply(await command('access_check',{course_id:body.course_id}));}
      if(action==='courses'||action==='state_get'||action==='admin_dashboard')return reply(await command(action));
      if(action==='course_download'){
        if(!Number.isInteger(body.course_id)||body.file_id!=='workbook')throw new Error('配套文件请求无效。');
        const file=await command('course_download',{course_id:body.course_id});
        if(!file||!/^wealth_lesson\d{2}\.xlsx$/.test(file.filename)||typeof file.base64!=='string')throw new Error('配套文件暂时不可用。');
        return reply(file);
      }
      if(action==='state_save'){
        const all=await command('courses');
        const full=all.courses.filter(c=>!c.locked);
        if(!Number.isInteger(body.revision)||body.revision<0)throw new Error('学习记录版本无效。');
        const previous=await command('state_get');
        const state=preserveHiddenState(sanitizeState(body.state,full),previous.state,full);
        return reply(await command('state_save',{state,revision:body.revision}));
      }
      if(action==='quiz_submit'){
        if(!Number.isInteger(body.course_id)||!Number.isInteger(body.course_revision)||!uuid.test(body.attempt_id)||!body.answers||typeof body.answers!=='object'||Array.isArray(body.answers))throw new Error('答题记录格式无效。');
        return reply(await command(action,{course_id:body.course_id,course_revision:body.course_revision,attempt_id:body.attempt_id,answers:body.answers}));
      }
      await command('admin_check');
      if(action==='create_student'){
        if(typeof body.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)||body.email.length>250||typeof body.password!=='string'||body.password.length<12||body.password.length>128||!Number.isInteger(body.max_devices)||body.max_devices<1||body.max_devices>10)throw new Error('请检查邮箱、密码和设备上限。');
        const name=typeof body.display_name==='string'?body.display_name.trim().slice(0,80):'';if(!name)throw new Error('请填写学员姓名或称呼。');
        const created=await remote('/auth/v1/admin/users',{email:body.email.toLowerCase(),password:body.password,email_confirm:true});
        await command('student_created',{user_id:created.id||created.user?.id,display_name:name,max_devices:body.max_devices});return reply({ok:true});
      }
      if(action==='profile_update'){
        if(!uuid.test(body.user_id)||!['active','pending','blocked'].includes(body.status)||!Number.isInteger(body.max_devices)||body.max_devices<1||body.max_devices>10)throw new Error('人员设置无效。');
        return reply(await command(action,{user_id:body.user_id,status:body.status,max_devices:body.max_devices}));
      }
      if(action==='device_update'){
        if(!uuid.test(body.device_id)||!['active','revoked'].includes(body.status))throw new Error('设备设置无效。');
        return reply(await command(action,{device_id:body.device_id,status:body.status}));
      }
      if(action==='course_save'){
        if(!Number.isInteger(body.expected_revision)||body.expected_revision<0||typeof body.published!=='boolean')throw new Error('课程版本或发布状态无效。');
        const course=validateCourse(body.course);return reply(await command(action,{course,expected_revision:body.expected_revision,published:body.published}));
      }
      throw new Error('UNKNOWN_ACTION');
    }catch(error){
      const message=String(error?.message||'请求失败');
      const code=Object.keys(messages).find(k=>message.includes(k));
      const status=code==='PAYMENTS_NOT_CONFIGURED'?503:['RPC_UNAVAILABLE','CHAIN_UNAVAILABLE','WRONG_CHAIN'].includes(code)?503:code==='INVOICE_NOT_FOUND'?404:['INVOICE_STATE','IDEMPOTENCY_CONFLICT','PRODUCT_UPDATED','TRANSACTION_ALREADY_USED'].includes(code)?409:['AUTH_REQUIRED','SESSION_EXPIRED','INVALID_CREDENTIALS','REAUTH_FAILED'].includes(code)?401:['ADMIN_REQUIRED','ACCOUNT_RESTRICTED','DEVICE_RESTRICTED','COURSE_ACCESS_REQUIRED','FEATURE_DISABLED'].includes(code)?403:['COURSE_UPDATED','PRODUCT_UPDATED','ORDER_STATE','EMAIL_UNAVAILABLE'].includes(code)?409:['COURSE_NOT_FOUND','ORDER_NOT_FOUND','USER_NOT_FOUND'].includes(code)?404:['ORDER_RATE_LIMIT','AUTH_RATE_LIMIT'].includes(code)?429:code==='AUTH_UNAVAILABLE'?503:error.status||400;
      return reply({error:code?messages[code]:message.includes('Invalid login credentials')?'邮箱或密码不正确。':message.length<160&&!/SQL|relation|column|function|syntax|permission|constraint/i.test(message)?message:'操作未完成，请刷新后重试。',code:code||'REQUEST_FAILED',...(error.retry_after?{retry_after:error.retry_after}:{})},status);
    }
  };
}
