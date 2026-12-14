import type { CampusIcon } from '../../ui/campus-icon.ts';

// Match the same service in the launcher and directory, irrespective of its position.
// Never send catalog titles to a third party to fetch icons.
type Color = 'sky' | 'blue' | 'mint' | 'red' | 'orange' | 'purple';
type Appearance = readonly [CampusIcon, Color];
const rules: readonly [RegExp, CampusIcon, Color][] = [
  [/财务/, 'finance', 'orange'], [/缴费|计费/, 'wallet', 'purple'],
  [/办事大厅/, 'office', 'purple'], [/填报/, 'note', 'red'],
  [/智慧教室/, 'school', 'mint'], [/一卡通|校园卡/, 'card', 'sky'],
  [/场馆/, 'ball', 'mint'], [/体测/, 'ball', 'red'], [/VPN/i, 'vpn', 'red'],
  [/图书/, 'book', 'purple'], [/邮件/, 'mail', 'red'],
  [/大仪|仪器|化学品/, 'lab', 'mint'], [/CG实验|软件/, 'code', 'blue'],
  [/教务系统（新）/, 'board', 'mint'], [/教务系统|研究生/, 'hall', 'blue'],
  [/BB|培训|学习通/, 'book', 'orange'], [/就业|招聘|会议/, 'case', 'sky'],
  [/学工|电话簿/, 'people', 'purple'], [/教[学育]|党校/, 'course', 'orange'],
  [/心理/, 'heart', 'red'], [/文件|证明|推荐表/, 'file', 'sky'],
  [/资讯|新闻/, 'news', 'blue'], [/搜/, 'search', 'mint'],
];
const categories: Readonly<Partial<Record<string, Appearance>>> = {
  教学学习: ['course', 'blue'], 财务资产: ['wallet', 'orange'],
  校园生活: ['school', 'mint'], 科研创新: ['lab', 'purple'],
  就业服务: ['case', 'blue'], 证明打印: ['grades', 'mint'],
  正版软件: ['code', 'purple'], 系统直通车: ['globe', 'sky'],
  行政办公: ['file', 'blue'], 生活便利: ['heart', 'red'],
};

export function serviceAppearance(name: string, category: string): Appearance {
  for (const [pattern, icon, tone] of rules) if (pattern.test(name)) return [icon, tone];
  return Object.prototype.hasOwnProperty.call(categories, category) ? categories[category]! : ['grid', 'blue'];
}
