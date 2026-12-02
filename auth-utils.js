export function safeLearningHash(value){
 if(typeof value!=='string'||value.length>240)return '#/account';
 if(/^#\/(?:account(?:\/(?:settings|courses|records|wallet|memberships|orders|purchases|notifications))?|catalog|lab|review|progress)$/.test(value))return value;
 if(/^#\/purchase\/[1-9]\d{0,5}$/.test(value))return value;
 if(/^#\/course\/[1-9]\d{0,5}(?:\/(?:overview|concepts|formulas|cases|calculator|quiz)(?:\/[a-z][a-z0-9-]{0,60})?)?$/.test(value))return value;
 return '#/account';
}
export const authRoute=hash=>/^#\/auth\/(?:login|register|recover|verify|reset)$/.test(hash);
export const passwordValid=value=>typeof value==='string'&&value.length>=12&&value.length<=128;
export const emailValid=value=>typeof value==='string'&&value.length<=250&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function publicAuthError(){return '账户服务暂时不可用，请稍后重试。';}
