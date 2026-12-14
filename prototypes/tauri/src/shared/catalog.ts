import catalog from '../services.json';

export type Service = { name: string; url: string; category: string; kind: '应用' | '服务'; desc?: string; visits?: number; appId?: string; mobileUrl?: string; iconUrl?: string };
export const services = catalog as Service[];
