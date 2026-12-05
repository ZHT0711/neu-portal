/** Complete Flutter core/demo_data.dart snapshot (2026-10-30). No live-account cache data. */
import type { CourseSlot, PlannerEvent, NewsItem, PortalApp, TodoItem, DataCard, ServiceSection, PortalUser } from '../domain/models.ts';
import type { GradeSemester } from '../domain/grades.ts';
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
export const anchorWeekStart = '2026-10-25';
export const anchorWeekNumber = 9;
export const demoUser: PortalUser = deepFreeze({ uid: '0', name: '东大学子', sid: '20250001', identity: '本科生', department: '计算机科学与工程学院', email: 'student@mails.neu.edu.cn', avatarUrl: '' });
export const demoSchedule: CourseSlot[] = deepFreeze([
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 1,
    "startMinutes": 630,
    "endMinutes": 730,
    "name": "高等数学",
    "room": "教学楼A101"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 12,
    "weekday": 1,
    "startMinutes": 840,
    "endMinutes": 940,
    "name": "大学生心理健康",
    "room": "信息楼B202"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 1,
    "startMinutes": 960,
    "endMinutes": 1060,
    "name": "体育(一)",
    "room": "待定"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 2,
    "startMinutes": 510,
    "endMinutes": 610,
    "name": "线性代数",
    "room": "教学楼A101"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 2,
    "startMinutes": 630,
    "endMinutes": 730,
    "name": "思想政治理论课",
    "room": "教学楼A404"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 2,
    "startMinutes": 960,
    "endMinutes": 1060,
    "name": "离散数学",
    "room": "教学楼A305"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 3,
    "startMinutes": 630,
    "endMinutes": 730,
    "name": "高等数学",
    "room": "教学楼A101"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 3,
    "startMinutes": 840,
    "endMinutes": 940,
    "name": "离散数学",
    "room": "教学楼A305"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 4,
    "startMinutes": 840,
    "endMinutes": 940,
    "name": "线性代数",
    "room": "教学楼A101"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 5,
    "startMinutes": 510,
    "endMinutes": 610,
    "name": "高等数学",
    "room": "教学楼A101"
  },
  {
    "teacher": "",
    "kind": "course",
    "weekStart": 1,
    "weekEnd": 99,
    "weekday": 5,
    "startMinutes": 1110,
    "endMinutes": 1210,
    "name": "程序设计基础",
    "room": "教学楼B109"
  }
]);
export const demoExams: PlannerEvent[] = deepFreeze([
  {
    "room": "教学楼A101",
    "note": "闭卷，带学生证与计算器",
    "kind": "exam",
    "deletable": false,
    "id": "demo-exam-1",
    "name": "高等数学 期中考试",
    "dateIso": "2026-11-04",
    "startMinutes": 1110,
    "endMinutes": 1230
  },
  {
    "room": "计算中心B301",
    "note": "",
    "kind": "exam",
    "deletable": false,
    "id": "demo-exam-2",
    "name": "程序设计基础 期中机考",
    "dateIso": "2026-12-16",
    "startMinutes": 1110,
    "endMinutes": 1200
  },
  {
    "room": "体育馆",
    "note": "",
    "kind": "exam",
    "deletable": false,
    "id": "demo-exam-3",
    "name": "高等数学 期末考试",
    "dateIso": "2027-01-13",
    "startMinutes": 510,
    "endMinutes": 630
  },
  {
    "room": "教学楼A101",
    "note": "",
    "kind": "exam",
    "deletable": false,
    "id": "demo-exam-4",
    "name": "线性代数 期末考试",
    "dateIso": "2027-01-15",
    "startMinutes": 510,
    "endMinutes": 630
  }
]);
export const demoNews: NewsItem[] = deepFreeze([
  {
    "url": "",
    "picUrl": "",
    "id": "1",
    "title": "东北大学唐立新教授应邀参加2026年国际议员友好交流论坛",
    "date": "2026-10-27",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "2",
    "title": "东北大学2026年“廉洁文化月”启动仪式暨“廉洁大讲堂”首场报告会举行",
    "date": "2026-10-23",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "3",
    "title": "东北大学未来技术学院王鸣瑞副教授合作在Nature发表头戴式无线介观显微成像设备研究成果",
    "date": "2026-10-23",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "4",
    "title": "东北大学第二届交叉学科青年人才创新发展论坛举行",
    "date": "2026-10-21",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "5",
    "title": "东北大学：百年弦歌犹叩问 育人兴邦启新程",
    "date": "2026-10-19",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "6",
    "title": "【弘扬教育家精神】远德玉：鹤落此间时，严谨治学路",
    "date": "2026-10-16",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "7",
    "title": "【学习贯彻党的二十届四中全会精神】以数字融通赋能善治善教",
    "date": "2026-10-16",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "8",
    "title": "信息科学与工程学院成立30周年暨电工学系创建103周年学科传承与高质量发展大会召开",
    "date": "2026-10-14",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "9",
    "title": "中国科学院院士田刚来校为师生作科普报告",
    "date": "2026-10-14",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "10",
    "title": "东北大学举办未来技术人才培养研讨会",
    "date": "2026-10-12",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "11",
    "title": "东北大学工业具身智能交叉研究中心成立大会暨学术报告会举行",
    "date": "2026-10-12",
    "category": "东大要闻"
  },
  {
    "url": "",
    "picUrl": "",
    "id": "12",
    "title": "【科技日报】利用宇宙学观测探索中微子绝对质量有了新依据",
    "date": "2026-10-09",
    "category": "媒体东大"
  }
]);
export const demoApps: PortalApp[] = deepFreeze([
  {
    "appId": "138",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20260123/UG/904b30d9f7127265d89e1c1b6345de25.png",
    "desc": "",
    "category": "教学学习",
    "visits": 2785049,
    "name": "教务系统（新）",
    "url": "https://jwxt.neu.edu.cn"
  },
  {
    "appId": "4",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/eT/7ba3efd02fa39289ecbba59f6e979891.png",
    "desc": "",
    "category": "财务资产",
    "visits": 1287092,
    "name": "财务系统",
    "url": "https://cw.neu.edu.cn/WFManager/home2.jsp"
  },
  {
    "appId": "62",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/qz/498def6dd099f986409ba1d45d43ac66.png",
    "desc": "",
    "category": "财务资产",
    "visits": 2178906,
    "name": "缴费服务大厅",
    "url": "https://pay.neu.edu.cn/drCasLogin"
  },
  {
    "appId": "2",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Wn/e122eb1b51d6b14cc6cc9001e21cce2d.png",
    "desc": "",
    "category": "公共服务",
    "visits": 1578802,
    "name": "VPN服务",
    "url": "https://webvpn.neu.edu.cn/portal"
  },
  {
    "appId": "1",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/tQ/559c7da02fc691a7eba1142f9e118c72.png",
    "desc": "",
    "category": "公共服务",
    "visits": 762910,
    "name": "办事大厅",
    "url": "https://ehall.neu.edu.cn/db_portal/service_personal"
  },
  {
    "appId": "44",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/O5/70324c9780c80279ec78fb3bd7ea2c4e.png",
    "desc": "",
    "category": "公共服务",
    "visits": 149434,
    "name": "一号通智能填报",
    "url": "https://ehall.neu.edu.cn/service/v2/site/index"
  },
  {
    "appId": "41",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Mh/05bb558b62a1c4f8dc67ecf0e83560a6.png",
    "desc": "",
    "category": "校园生活",
    "visits": 512185,
    "name": "心理港湾",
    "url": "http://210.30.206.130/user/web-v2/sso"
  },
  {
    "appId": "18",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/kj/d86477b7e8256896c8454418014c262a.png",
    "desc": "",
    "category": "科研创新",
    "visits": 387571,
    "name": "科研系统",
    "url": "http://219.216.96.91/neusoftcas.jsp"
  },
  {
    "appId": "121",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20250804/Q6/522550d99d82522e781244228197452c.png",
    "desc": "新版学生邮件地址",
    "category": "公共服务",
    "visits": 474168,
    "name": "邮件系统",
    "url": "https://mails.neu.edu.cn/coremail/cmcu_addon/dbdxsso.jsp"
  },
  {
    "appId": "6",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/K9/2056c33da0669b79bcbe4d4f5e52702d.png",
    "desc": "",
    "category": "校园生活",
    "visits": 388886,
    "name": "一卡通系统",
    "url": "http://ecard.neu.edu.cn/selflogin/login.aspx"
  },
  {
    "appId": "130",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20251016/Hn/ed7860dfb93f2aeee6649d65b5da5534.png",
    "desc": "",
    "category": "教学学习",
    "visits": 330118,
    "name": "体测系统",
    "url": "http://210.30.202.96:8080"
  },
  {
    "appId": "21",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/qz/ae1339dc35b14b38e9dc406ec3092694.png",
    "desc": "",
    "category": "校园生活",
    "visits": 206106,
    "name": "图书馆系统",
    "url": "https://portal.neu.edu.cn/tp_up/up/subgroup/gotoLibirarySystem"
  },
  {
    "appId": "5",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/l0/08322c908530694e7a6c46d4942ccdbb.png",
    "desc": "",
    "category": "财务资产",
    "visits": 170379,
    "name": "大仪共享平台",
    "url": "http://sbgx.neu.edu.cn/lims/neu/cas/login"
  },
  {
    "appId": "24",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/qN/0f63f394a85ade35297bd5f4aebaf6a6.png",
    "desc": "",
    "category": "教学学习",
    "visits": 257990,
    "name": "教务BB系统",
    "url": "https://bb.neu.edu.cn/webapps/bb-sso-BBLEARN/index.jsp"
  },
  {
    "appId": "132",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20251126/yH/0189a07e0921e65e7474c6245ecaced9.png",
    "desc": "",
    "category": "组织人事",
    "visits": 272,
    "name": "培训管理",
    "url": "https://hr.neu.edu.cn/epxing-frame/api/v1/callBack/pxgl"
  },
  {
    "appId": "94",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/k1/3648514fe7767fdab5f4b08acf5a6c16.png",
    "desc": "",
    "category": "科研创新",
    "visits": 145399,
    "name": "创新创业管理系统",
    "url": "https://cxcy.neu.edu.cn/"
  },
  {
    "appId": "80",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/qH/bafb7a3b82774fad85b78cb7db37b1dd.png",
    "desc": "",
    "category": "教学学习",
    "visits": 150555,
    "name": "智慧教室",
    "url": "http://zhjs.neu.edu.cn/"
  },
  {
    "appId": "103",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/ox/fb300b541bf17b02ab5cf5741279e9fa.png",
    "desc": "",
    "category": "科研创新",
    "visits": 94927,
    "name": "知识产权运营管理平台",
    "url": "http://neuip.neu.edu.cn"
  },
  {
    "appId": "7",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/v9/2d3835ccfc9b1af1e5a0a568a8d20d3c.png",
    "desc": "",
    "category": "公共服务",
    "visits": 11506,
    "name": "网络计费系统",
    "url": "http://ipgw.neu.edu.cn:8800/sso/default/neusoft"
  },
  {
    "appId": "122",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20250819/4c/a4d217ec30f83b36e330331fe02eaefb.png",
    "desc": "",
    "category": "教学学习",
    "visits": 517861,
    "name": "学工系统",
    "url": "https://xg.neu.edu.cn/xsfw/sys/swmxggzptapp/*default/index.do"
  },
  {
    "appId": "125",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20250903/6F/9b4abc03dd5f41f767f1f1bdf2416208.png",
    "desc": "",
    "category": "教学学习",
    "visits": 74232,
    "name": "CG实验平台",
    "url": "http://neucsecg.neu.edu.cn"
  },
  {
    "appId": "137",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20260117/lc/ff9e06e8ed0ce527c6ec70d924abc54a.png",
    "desc": "",
    "category": "教学学习",
    "visits": 17920,
    "name": "教学质量监控与评价平台",
    "url": "http://zljk.neu.edu.cn"
  },
  {
    "appId": "9",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/vm/19785e1855ea411b5883c2edfbd8d53c.png",
    "desc": "",
    "category": "公共服务",
    "visits": 6578,
    "name": "场馆中心",
    "url": "http://219.216.96.64/redirect/cas/login"
  },
  {
    "appId": "31",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/8r/63399d68b1ccf4de9e01efc69011f18e.png",
    "desc": "",
    "category": "管理决策",
    "visits": 37135,
    "name": "站群系统",
    "url": "http://adminweb.neu.edu.cn"
  },
  {
    "appId": "124",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20250831/at/ac7e837e57d0da251cfb80fd313c8ecb.png",
    "desc": "",
    "category": "校园生活",
    "visits": 23346,
    "name": "网信服务问题反馈",
    "url": "https://plat.neu.edu.cn/xwb-support/mobile/add"
  },
  {
    "appId": "10",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Ok/555fe670092eb2a845b0891c147d8e20.png",
    "desc": "",
    "category": "科研创新",
    "visits": 4755,
    "name": "化学品实验平台",
    "url": "http://whp.neu.edu.cn/neu/public/"
  },
  {
    "appId": "91",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/6x/3a8c514d6dae487f066dba9d43a95424.png",
    "desc": "",
    "category": "校园生活",
    "visits": 20810,
    "name": "校内电话簿",
    "url": "https://plat.neu.edu.cn/telephone-directory/"
  },
  {
    "appId": "127",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20250911/xY/2a2ed16c2f9579e18ccf0f3f00316826.png",
    "desc": "",
    "category": "财务资产",
    "visits": 9486,
    "name": "公用房管理系统",
    "url": "http://210.30.202.99/extend_vgo/cas/login"
  },
  {
    "appId": "42",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Px/1f27af3e722db00b0b683c9beba89fd8.png",
    "desc": "",
    "category": "公共服务",
    "visits": 8248,
    "name": "规范性文件查询",
    "url": "https://plat.neu.edu.cn/normative-document/documents"
  },
  {
    "appId": "101",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Fc/422c382679a1dce21861c9a065695d8f.png",
    "desc": "",
    "category": "行政办公",
    "visits": 2542,
    "name": "巡检助手",
    "url": "https://plat.neu.edu.cn/inspection/pcservice"
  },
  {
    "appId": "105",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/X3/c0a4d9625510a2dbd17d0f9cf8e2a30e.png",
    "desc": "",
    "category": "行政办公",
    "visits": 14457,
    "name": "公文材料传递服务",
    "url": "https://plat.neu.edu.cn/officialdocumenttransmission/pcservice"
  },
  {
    "appId": "109",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/vF/b05d3867dd22be9d2ce5797ae9f2c32f.png",
    "desc": "",
    "category": "公共服务",
    "visits": 20441,
    "name": "教育资讯聚合平台",
    "url": "http://tszs.neu.edu.cn/"
  },
  {
    "appId": "110",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/Xq/48624ac4cdfc31f63bad81676a16f978.png",
    "desc": "",
    "category": "公共服务",
    "visits": 19848,
    "name": "智搜平台",
    "url": "https://so.neu.edu.cn/#/accessLogin?searchWord="
  },
  {
    "appId": "39",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/zx/0dc1e07c92c112bbbc303ea533a6b372.png",
    "desc": "",
    "category": "教学学习",
    "visits": 51909,
    "name": "毕业生就业信息网",
    "url": "http://job.neu.edu.cn/"
  },
  {
    "appId": "139",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20260410/DH/dfd771990490c3fdd61d47feb1075a27.png",
    "desc": "",
    "category": "公共服务",
    "visits": 4634,
    "name": "国际学术资源访问（需登录国际学术VPN）",
    "url": "https://scholar.edu.cn"
  },
  {
    "appId": "146",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20261008/Cg/97e129d26ae0ae6b3c70fe9fc5b30dd4.png",
    "desc": "",
    "category": "教学学习",
    "visits": 3208,
    "name": "数字党校",
    "url": ""
  },
  {
    "appId": "106",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/bR/872aea9ef9707d9f5107843dcf582283.png",
    "desc": "",
    "category": "行政办公",
    "visits": 1273,
    "name": "会议预约地址",
    "url": "http://210.30.206.223:8088/signal_web/into/201/3"
  },
  {
    "appId": "27",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/lm/c6f350873a2ddb9234261c8722943393.png",
    "desc": "",
    "category": "教学学习",
    "visits": 2129051,
    "name": "教务系统（旧）",
    "url": "http://219.216.96.4/eams"
  },
  {
    "appId": "14",
    "mobileUrl": "",
    "iconUrl": "https://personal.neu.edu.cn/portal/staticdata/open/image/20241220/u2/6de897e8ea923852ff3f10467741403a.png",
    "desc": "",
    "category": "教学学习",
    "visits": 861649,
    "name": "研究生系统（旧）",
    "url": "http://210.30.200.57/gmis5/oauthLogin/dbdxLogin"
  }
]);
export const demoTodos: TodoItem[] = deepFreeze([
  {
    "url": "",
    "title": "校园卡补办申请",
    "instance": "校园卡补办申请-示例流程",
    "node": "结束",
    "percent": 100,
    "time": "2026-10-13 10:17"
  },
  {
    "url": "",
    "title": "学生证补办申请",
    "instance": "学生证补办-示例流程",
    "node": "结束",
    "percent": 100,
    "time": "2026-08-23 17:54"
  },
  {
    "url": "",
    "title": "学生证补办申请",
    "instance": "学生证补办-示例流程",
    "node": "结束",
    "percent": 0,
    "time": "2026-08-23 21:43"
  }
]);
export const demoHotSearches: string[] = deepFreeze([
  "推免",
  "奖学金",
  "转专业",
  "绩点",
  "研究生",
  "保研",
  "研究生请销假",
  "校历"
]);
export const demoDataCards: DataCard[] = deepFreeze([
  {
    "unit": "",
    "name": "我的消息",
    "value": "0"
  },
  {
    "unit": "",
    "name": "未读邮件",
    "value": "10"
  },
  {
    "unit": "元",
    "name": "校园卡余额",
    "value": "***"
  },
  {
    "unit": "元",
    "name": "网费余额",
    "value": "35"
  }
]);
export const demoServices: ServiceSection[] = deepFreeze([
  {
    "name": "证明打印",
    "entries": [
      {
        "desc": "",
        "url": "https://ehall.neu.edu.cn/db_portal/guide?id=72FBA980-7752-449F-99AE-C912F934B722",
        "name": "中文在籍证明"
      },
      {
        "desc": "",
        "url": "https://ehall.neu.edu.cn/db_portal/guide?id=72FBA980-7752-449F-99AE-C912F934B722",
        "name": "英文在籍证明"
      },
      {
        "desc": "",
        "url": "https://ehall.neu.edu.cn/db_portal/guide?id=2325B038-9B8F-4F64-9D46-7B9C649C79FB",
        "name": "中文成绩单"
      },
      {
        "desc": "",
        "url": "https://ehall.neu.edu.cn/db_portal/guide?id=2325B038-9B8F-4F64-9D46-7B9C649C79FB",
        "name": "英文成绩单"
      }
    ]
  },
  {
    "name": "正版软件",
    "entries": [
      {
        "desc": "",
        "url": "http://software.neu.edu.cn/main.htm",
        "name": "正版软件平台"
      },
      {
        "desc": "",
        "url": "http://ms.neu.edu.cn/",
        "name": "微软office办公"
      },
      {
        "desc": "",
        "url": "http://software.neu.edu.cn/2020/1202/c8248a200780/page.htm",
        "name": "福昕高级PDF"
      },
      {
        "desc": "",
        "url": "http://software.neu.edu.cn/2021/0727/c8281a201677/page.htm",
        "name": "小牛翻译"
      }
    ]
  },
  {
    "name": "就业服务",
    "entries": [
      {
        "desc": "",
        "url": "http://job.neu.edu.cn/",
        "name": "招聘信息查询"
      },
      {
        "desc": "",
        "url": "http://job.neu.edu.cn/teachin",
        "name": "招聘会安排"
      },
      {
        "desc": "",
        "url": "http://job.neu.edu.cn/affair/rinfo",
        "name": "毕业推荐表打印"
      },
      {
        "desc": "",
        "url": "http://job.neu.edu.cn/melectronic/mstudent/online",
        "name": "就业协议签订"
      }
    ]
  },
  {
    "name": "生活便利",
    "entries": [
      {
        "desc": "",
        "url": "https://pay.neu.edu.cn/",
        "name": "线上缴费"
      },
      {
        "desc": "",
        "url": "",
        "name": "宿舍服务"
      },
      {
        "desc": "",
        "url": "https://ehall.neu.edu.cn/service/v2/matter/detail?id=1136",
        "name": "火车票优惠"
      },
      {
        "desc": "",
        "url": "http://hqfwdt.neu.edu.cn/repairredirect/website/index",
        "name": "后勤报修"
      }
    ]
  },
  {
    "name": "系统直通车",
    "entries": [
      {
        "desc": "",
        "url": "http://www.moe.gov.cn",
        "name": "中华人民共和国教育部"
      },
      {
        "desc": "",
        "url": "https://www.most.gov.cn",
        "name": "中华人民共和国科技部"
      },
      {
        "desc": "",
        "url": "https://www.nsfc.gov.cn",
        "name": "国家自然科学基金委"
      },
      {
        "desc": "",
        "url": "https://www.neu.edu.cn",
        "name": "东北大学主页"
      },
      {
        "desc": "",
        "url": "http://news.neu.edu.cn",
        "name": "东北大学新闻网"
      },
      {
        "desc": "",
        "url": "https://personal.neu.edu.cn/portal",
        "name": "校长直通车"
      }
    ]
  }
]);
export const demoSemesters: GradeSemester[] = deepFreeze([
  {
    "termCode": "",
    "current": true,
    "name": "2026-2027学年 第一学期（进行中）",
    "courses": [
      {
        "score": 92,
        "scoreRaw": "",
        "name": "高等数学",
        "credit": 5.0,
        "category": "必修"
      },
      {
        "score": 88,
        "scoreRaw": "",
        "name": "线性代数",
        "credit": 2.5,
        "category": "必修"
      },
      {
        "score": 95,
        "scoreRaw": "",
        "name": "程序设计基础",
        "credit": 4.0,
        "category": "必修"
      },
      {
        "score": null,
        "scoreRaw": "",
        "name": "离散数学",
        "credit": 3.0,
        "category": "必修"
      },
      {
        "score": 90,
        "scoreRaw": "",
        "name": "思想政治理论课",
        "credit": 3.0,
        "category": "必修"
      },
      {
        "score": 91,
        "scoreRaw": "",
        "name": "大学生心理健康",
        "credit": 2.0,
        "category": "必修"
      },
      {
        "score": 85,
        "scoreRaw": "",
        "name": "体育(一)",
        "credit": 1.0,
        "category": "体育"
      }
    ]
  }
]);
export const demoSnapshot = deepFreeze({
  mode: 'demo' as const, accountKey: 'demo', capturedAt: '2026-10-30',
  user: demoUser, scheduleTemplate: demoSchedule, exams: demoExams, news: demoNews, apps: demoApps,
  todos: demoTodos, hotSearches: demoHotSearches, dataCards: demoDataCards, services: demoServices, semesters: demoSemesters,
});
/** Every entry to demo obtains independent writable UI data; never seed a live account from this. */
export function createDemoSnapshot(): typeof demoSnapshot { return structuredClone(demoSnapshot); }
