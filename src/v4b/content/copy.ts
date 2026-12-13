// Player-facing copy for V4 方案 B「墨焰聚灵」.
// Strict adherence to 05/07 design docs, 393px portrait budgets, and compliance terminology.
import type { Copy } from './copy-schema.js';

const market = { title: '仙家坊市', intro: '购宝、换货或散劫。灵石不足可签灵债契，限两战还清。' };
const forge = { title: '器炉洞天', intro: '点选玉轮一槽，开锋、重铸拓窍或熔宝换取灵石。' };
const dojo = { title: '悟道碑林', intro: '择一脉受传承，立护送誓。客剑助战，再访正道还可散劫。' };
const ruins = { title: '古修秘境', intro: '首层稳获灵石与拓窍，深探可得上品，亦可能招来伏兵与劫云。' };
const spring = { title: '灵泉洞府', intro: '引泉回血、吐纳满珠或散劫调阵，只取其一。' };
const elite = { title: '镇妖破禁', intro: '击破重甲守卫，得80额外灵石，择上品奇珍或拓窍。', bannerSub: '守住红封，待破绽一击碎甲' };
const patrol = { title: '山野伏妖', intro: '三路妖潮，镇守山门。斩妖取灵石，战后三选一。', bannerSub: '飞剑破阵，离火清群' };

export const COPY: Copy = {
  ui: {
    gameTitle: '随时修仙',
    subtitle: '墨焰聚灵',
    start: '踏剑下山',
    continueRun: '继续历练',
    again: '再次下山',
    toTitle: '返回山门',
    resume: '续战',
    restart: '重起一趟',
    pause: '暂歇',
    readOnlyProfile: '存档来自更新的版本，本次修行不会记录。',
    savePending: '存档暂未写入，切勿关闭，稍后自动重试。',
    saveDetached: '别处已有更新的存档，已为你保留；本趟不再记录。',
    skip: '跳过',
    skipHint: '不污染盘面，改领 +{stones} 灵石',
    nextWave: '迎下一波',
    enterNode: '踏入此关',
    confirm: '确认',
    stones: '灵石',
    hp: '山门',
    clouds: '墨云',
    unresolved: '未了事',
    realm: '境界',
    act: '幕',
    pickOne: '选择奖励',
    drawLot: '摇一签',
    lotTitle: '山门问签',
    lotHint: '抽取一支灵签，查看本次历练的机缘',
    mapHint: '点亮起的印信择路，向上破境',
    offerHint: '轻点选择，再点一次收取。长按查看详情',
    equipHint: '点槽位装配，或再点卡片收入行囊',
    relicHint: '再点一次卡片，收取这件奇珍',
    swapLot: '改换素竹',
    carryOn: '执签下山',
    tiers: ['青瓷', '哑金', '朱砂'],
    emptySlot: '空',
    emptySlotDesc: '空槽可在战后装入法宝。',
    singleTier: '沿用青瓷效果',
    seal: '封',
    charging: '蓄灵',
    nextTier: '{tier} · 进阶{percent}%',
    topEffect: '{art} · {tier}：{effect}',
    slotNumber: '槽 {n}',
    openingSlot: '起手位',
    noMod: '未装拓窍',
    tuneHint: '依次点两个槽位互换，首槽先上阵',
    restore: '还原',
    bag: '行囊',
    bagHint: '选取法宝或拓窍，再点槽位装入',
    artBook: '法宝谱',
    wheelSection: '轮盘五槽',
    dantianSection: '丹田 · 聚灵珠',
    bodySection: '本命心法',
    manualsSection: '已得心法',
    relicsSection: '已得奇珍',
    none: '暂无',
    back: '返回',
    resonanceTitle: '共鸣',
    previous: '上一页',
    next: '下一页',
    effects: '特效',
    effectsStandard: '标准',
    effectsSimple: '精简',
    settings: '设置',
    wave: '第 {current} 波 / {total}',
    combo: '{n} 连斩',
    resonance: {
      withArt: '共鸣·{art}',
      withBody: '契合·{body}',
      bridge: '跨系·{a}×{b}',
    },
    actNames: ['山门初试', '江湖风云', '洞天渡劫'],
    settlementWin: '渡劫飞升',
    settlementLose: '暂歇归山',
    runNo: '第 {n} 趟历练',
    unlockTitle: '新解锁',
    diagnosisTitle: '历练回顾',
    statsTitle: '本次战绩',
    stats: {
      kills: '伏妖',
      maxCombo: '最高连斩',
      casts: '破封次数',
      dantian: '丹田绝技',
      voided: '溢出灵力',
      time: '历练用时',
    },
  },

  hints: {
    rotate: '拨转玉轮，把要充灵的法宝送入顶位',
    manual: '红封已满三阶，轻点印面立刻破封！',
    dantian: '点满珠放剑雨，敌近或满4秒自动护主',
    lock: '轻点上半屏强敌，可打上朱砂锁头标',
    sanxiuDraw: '入窍聚灵两成，斩妖也能养满盘心珠',
    sanxiuPour: '再点任意外槽，把管中灵气灌进去',
    breakWindow: '强敌露朱砂破绽，快点红封打断！',
    breakTap: '心魔破绽已露，点它本体打断！',
    bagFull: '行囊已满：拖到空槽，或先跳过',
    skip: '不合盘面可跳过，直接换领灵石',
  },

  stamps: {
    clear: '清',
    defeat: '伏诛',
    combo10: '十连斩',
    combo50: '五十连斩',
    breakThrough: '破！',
    realmUp: '破境',
    ascend: '飞升',
    broken: '碎甲',
  },

  realms: {
    lianqi: '练气',
    zhuji: '筑基',
    jindan: '金丹',
  },

  bodies: {
    sanxiu: {
      name: '空丹田散修',
      tagline: '入窍聚珠，剑雨护主',
      desc: '入窍聚灵两成，击杀回灵。未满时点珠抽顶窍半数灵气，再点外槽灌入',
    },
    yaotong: {
      name: '丹鼎药童',
      tagline: '顺文逆武，三丹开炉',
      desc: '邻槽每收12点溢灵凝丹：顺拨文火手爆，逆拨武火升3阶发',
    },
    leigu: {
      name: '雷骨行者',
      tagline: '长弧跨槽，一划奔雷',
      desc: '单向每跨1槽积1层奔雷劲；短拨灌新顶窍，长弧跨路劈雷',
    },
  },

  ults: {
    guiyuan: {
      name: '诛邪剑雨',
      verb: '诛',
      desc: '满珠点按放剑雨，亮阶越多越强。敌近或满4秒有敌时自动护主',
    },
    jiuzhuan: {
      name: '九转开炉',
      verb: '炼',
      desc: '耗丹田36点，引爆全盘文武丹并将36点均分0阶空槽',
    },
    zixiao: {
      name: '紫霄引雷',
      verb: '雷',
      desc: '耗尽全部奔雷劲，按层数劈下等量紫霄天雷击锁头与高血怪',
    },
  },

  arts: {
    sword: {
      name: '青冥飞剑',
      short: '飞剑',
      verb: '斩',
      tiers: ['单剑快刺（1主弹）', '穿列三剑（2主弹）', '满路青朱剑雨（3主弹）'],
      flavor: '剑气如水，坐镇顶位便连绵不绝',
    },
    fire: {
      name: '离火阵',
      short: '离火',
      verb: '落',
      tiers: ['单路火舌焚敌', '双路连焰灼烧', '封门三路火海，减速灼烧'],
      flavor: '南明离火落道成墙，专克群妖冲阵',
    },
    bell: {
      name: '护山玉钟',
      short: '玉钟',
      verb: '罩',
      tiers: ['微震击退近身妖物', '震退并补1层青钟护盾', '全线重钟大退敌'],
      flavor: '钟声一起山门自稳，护身稳阵两不误',
    },
    greatsword: {
      name: '破岳重剑',
      short: '重剑',
      verb: '斩',
      tiers: ['青瓷蓄势，满三阶亲点破封', '悬封提前释：纵劈穿轻甲斩首', '满红破封：巨剑天降碎重甲震后排'],
      flavor: '重剑无锋，蓄满红封一剑劈开铁壁',
    },
    thunder: {
      name: '九霄雷印',
      short: '雷印',
      verb: '雷',
      tiers: ['青瓷蓄势，满三阶亲点破封', '悬封提前释：粗雷劈最高血3怪', '满红破封：全屏九道紫霄天雷连劈'],
      flavor: '引九霄清雷入印，群妖强敌一并扫清',
    },
    pearl: {
      name: '定风珠',
      short: '风珠',
      verb: '定',
      tiers: ['青瓷蓄势，满三阶亲点破封', '悬封提前释：半场定身1.0秒', '满红破封：全场停步1.5秒并消敌弹'],
      flavor: '一珠压定八方风波，弹雨与妖阵皆止',
    },
    stamp: {
      name: '翻山铜印',
      short: '铜印',
      verb: '镇',
      tiers: ['青瓷蓄势，满三阶亲点破封', '悬封提前释：掀翻整排击退半程', '满红破封：巨印封路重砸全屏退线'],
      flavor: '山岳之势压顶而落，贴门妖潮尽数掀翻',
    },
    pipe: {
      name: '虹吸灵管',
      short: '灵管',
      verb: '引',
      tiers: ['顶位将入流100%导入远槽，满3阶每4拍震穿心灵击', '', ''],
      flavor: '暗渠引灵滴水不漏，专替远位蓄大招',
    },
    ladle: {
      name: '渡灵玉瓢',
      short: '玉瓢',
      verb: '渡',
      tiers: ['亲点破封，将实扣灵点平分泼向左右两邻槽', '', ''],
      flavor: '一瓢舀尽满槽真灵，分润两旁邻窍',
    },
    censer: {
      name: '聚灵香炉',
      short: '香炉',
      verb: '聚',
      tiers: ['顶位每满1阶积1缕青烟(上限3)，转离时附给新顶位追招', '', ''],
      flavor: '香烟袅袅不肯白散，化作下位剑影余韵',
    },
  },

  mods: {
    shallow: {
      name: '浅口窍',
      desc: '容量改18(每阶6)，单发缩窄，溢渡按真超额计',
    },
    abyss: {
      name: '深渊窍',
      desc: '容量改54(每阶18)，单发重击震裂整排并必碎重甲',
    },
    twin: {
      name: '双溢窍',
      desc: '顶位满3阶加快溢渡金珠抵邻，平分比例与总量不变',
    },
    lock: {
      name: '锁灵封',
      desc: '自动法宝转为红封，满3阶可跨普通战留作瞬发大招',
    },
    burst: {
      name: '破封口',
      desc: '红封满3阶自动轰出；遇朱砂破绽窗暂停待亲点',
    },
    backflow: {
      name: '回流底',
      desc: '仅亲点破封生效，释后在原槽留存1阶底灵',
    },
    hover: {
      name: '悬封匣',
      desc: '允许红封2阶提前亲点释放，严格扣除整1阶灵点',
    },
    gourd: {
      name: '倒扣葫口',
      desc: '自动法宝离顶后，每拍衰减由1.2点降为0.5点',
    },
  },

  relics: {
    splitSword: {
      name: '分影剑匣',
      desc: '自动法宝主出招时，额外发1道半宽追踪青影',
      stack: '每层+1道（上限3）',
    },
    prism: {
      name: '折光玄镜',
      desc: '直线弹道触碰屏幕左右边缘时，折射弹跳1次',
      stack: '每层+1次折射',
    },
    pierceFeather: {
      name: '穿云灵翎',
      desc: '单目标弹道命中后，额外穿透身后1名敌人',
      stack: '每层多穿透1怪',
    },
    whirlTassel: {
      name: '回旋剑穗',
      desc: '3阶朱砂主弹道飞抵屏顶后，折返回旋再切战场',
      stack: '每层剑体加宽',
    },
    swordManual: {
      name: '万剑残谱',
      desc: '单战每发满25道主弹道，山门两侧齐射6柄虚剑',
      stack: '每层+3柄虚剑',
    },
    thunderBell: {
      name: '引雷铜铃',
      desc: '每拍后首次单向跨1槽，在划过战路劈1道青雷',
      stack: '每层+1道余雷',
    },
    chimeJade: {
      name: '响齿鸣玉',
      desc: '单笔连拨≥3槽松手，吐震波并红线内补0.5拍入流',
      stack: '每层震波加宽',
    },
    thunderCore: {
      name: '紫霄雷核',
      desc: '雷电命中时向1名邻路怪跳1道电弧（同雷不复跳）',
      stack: '每层多跳1邻怪',
    },
    arcRing: {
      name: '电弧玉环',
      desc: '雷电击杀存4点雷烬，下次亲点红封全数引爆雷圈',
      stack: '每层+2点雷烬',
    },
    twinChannel: {
      name: '双渠引玉',
      desc: '顶位每次触发满阶溢渡，沿金珠落点炸1颗追踪微弹',
      stack: '每层+1颗微弹',
    },
    chainClasp: {
      name: '连环玉扣',
      desc: '筑基后生效：邻槽溢满余量顺时针续传异色未满槽',
      stack: '每层多传1槽（上限3）',
    },
    bridge: {
      name: '跨槽灵桥',
      desc: '顶位溢渡改为35%/35%/30%分给两邻与绑定远槽',
      stack: '每层远路附1桥灵箭',
    },
    triBell: {
      name: '三色共鸣铃',
      desc: '盘面刚凑齐青、金、朱三阶瞬间，齐发1道三色剑幕',
      stack: '每层+1道剑幕',
    },
    volley: {
      name: '同色齐射符',
      desc: '亲点3阶红封时，其余满3阶红封齐发并倒空至0',
      stack: '唯一（不可叠层）',
    },
    quakeDrum: {
      name: '破封余震鼓',
      desc: '每次破封按释放前阶数，推开1/2/3圈击退气浪',
      stack: '每层击退加远',
    },
    abacus: {
      name: '血玉算盘',
      desc: '坊会等处花石压1颗金珠，下战首换岗充12点灵',
      stack: '每层附3枚金钱镖',
    },
    stoneLion: {
      name: '护山石狮',
      desc: '每战开场自带1层青石护盾，抵挡1次敌方撞击',
      stack: '每层+1层盾（上限3）',
    },
  },

  lots: {
    qingshi: {
      name: '青石问路',
      grade: '素竹·中平',
      desc: '开局随身携带50灵石，行囊充裕好周转',
    },
    qingzhuang: {
      name: '轻装下山',
      grade: '素竹·中平',
      desc: '开局行囊多带1枚基础拓窍，早一步改池',
    },
    shunfeng: {
      name: '顺风借势',
      grade: '素竹·中平',
      desc: '首战所有已装外槽自带12点青瓷灵气起手',
    },
    shouzhuo: {
      name: '守拙藏锋',
      grade: '素竹·中平',
      desc: '开局获青石盾挡2击，但第1幕敌人不掉灵石',
    },
    jianming: {
      name: '剑鸣匣中',
      grade: '双环·上吉',
      desc: '携奇珍《分影剑匣》下山，起手便有青影随行',
    },
    xiangchi: {
      name: '响齿来雷',
      grade: '双环·上吉',
      desc: '携奇珍《引雷铜铃》下山，拨盘跨槽即可引雷',
    },
  },

  enemies: {
    crow: { name: '墨鸦', line: '成群俯冲的寻常山妖' },
    bat: { name: '鬼蝠', line: '之字疾掠，飘忽难捉' },
    fox: { name: '赤狐', line: '脚程飞快，直扑山门' },
    golem: { name: '玄铁石傀', line: '身披重甲，须破甲重击' },
    banner: { name: '招魂幡主', line: '止步后排摇幡，宜锁头速斩' },
    boss: { name: '山君', line: '百兽之长，啸震山林！' },
    caveKing: { name: '古窟妖王', line: '盘踞幽窟百载，威压如山！' },
    heartDemon: { name: '本我心魔', line: '照见你手中招式，破妄方得大道' },
  },

  nodes: {
    n1_firstFight: {
      title: '山门试锋',
      intro: '初下山门正逢墨鸦与石傀挡道，借机试手拨盘、换岗与破甲。',
      banner: '山门试锋',
      bannerSub: '拨转玉轮，蓄红重剑碎石傀重甲',
    },
    n2a_crowTide: {
      title: '快鸦蔽空',
      intro: '山道上空墨鸦成阵疾冲，火海连烧正趁手，清得越快越痛快。',
      banner: '墨鸦袭道',
      bannerSub: '快妖成潮，离火铺路稳守阵门',
    },
    n2b_bannerHunt: {
      title: '斩幡清源',
      intro: '招魂幡主缩在后排摇幡召鸦，点怪锁头先斩源头最省力。',
      banner: '幡主拦路',
      bannerSub: '轻点后排幡主，锁头斩断妖源',
    },
    a1_market: market, a1_dojo: dojo, a1_ruins: ruins, a1_forge: forge, a1_spring: spring, a1_elite: elite,
    n4_mountainLord: {
      title: '山君破境',
      intro: '啸声震落松针，重甲山君踞道拦关！斩破此劫便可迈入筑基。',
      banner: '山君临门',
      bannerSub: '蓄满红封破重甲，一战踏入筑基',
    },
    a2_pass: { ...patrol, title: '古道妖影' }, a2_market: market, a2_ruins: ruins,
    a2_patrol: { ...patrol, title: '幽谷招魂', bannerSub: '锁定幡主，先斩后排' },
    a2_dojo: { ...dojo, title: '宗门道场' }, n7_eliteBreak: elite, a2_spring: spring, a2_forge: forge,
    a2_tide: { ...patrol, title: '万妖奔袭' },
    n8_caveKing: {
      title: '古窟妖王',
      intro: '幽窟深处妖气翻涌，古窟妖王统众而来。克此大敌即成金丹双灵河！',
      banner: '古窟妖王',
      bannerSub: '克此妖王破境金丹，开双灵河',
    },
    n9_harvest: {
      title: '灵河试锋',
      intro: '初结金丹灵气奔涌，正好借漫山妖潮试遍周身法宝，痛快清场！',
      banner: '金丹灵河',
      bannerSub: '双河灌顶，尽情倾泻满盘剑雨',
    },
    n10_heartDemon: {
      title: '本我心魔',
      intro: '镜湖照出执剑身影，心魔借你旧招来试道心。入阵禁制先散跨战红封。',
      banner: '镜湖问心',
      bannerSub: '入阵红封归零，破妄方见真我',
    },
    a3_dojo: dojo, a3_market: market, a3_ruins: ruins, a3_forge: forge, a3_spring: spring,
    a3_patrol: patrol, a3_elite: elite,
    n12_tribulation: {
      title: '九霄渡劫',
      intro: '九霄墨云压顶，天劫法相降临！拆散云结或强攻法相，渡过便成飞升！',
      banner: '九霄天劫',
      bannerSub: '顶住墨云天雷，破劫直上九霄',
    },
  },

  choices: {
    refresh: { name: '换一架', desc: '重置三件货品' },
    dispel: { name: '散劫', desc: '消一朵渡劫墨云' },
    leave: { name: '离坊', desc: '保留灵石，继续上路' },
    hone: { name: '开锋淬炼', desc: '法宝开锋，威力提高25%' },
    reforge: { name: '重铸拓窍', desc: '原拓窍拆回行囊' },
    salvage: { name: '熔宝化石', desc: '销毁法宝，保留槽上拓窍' },
    sword: { name: '飞剑', desc: '以剑化影' },
    thunder: { name: '雷法', desc: '引雷贯阵' },
    overflow: { name: '溢灵', desc: '借灵渡窍' },
    seal: { name: '红封', desc: '蓄满破禁' },
    explore: { name: '再探深一层', desc: '或遇伏兵、伤及山门、染上劫云' },
    pact: { name: '签魔契取宝', desc: '多取一件上品，添一云，下战招伏兵' },
    withdraw: { name: '见好就收', desc: '带走所得，退出秘境' },
    heal: { name: '引泉疗伤', desc: '恢复山门最大气血的35%' },
    restTune: { name: '散劫清心', desc: '消一朵墨云，免费调阵易位' },
    restFill: { name: '闭关吐纳', desc: '聚灵珠与一格红封蓄满入战' },
  },

  factions: {
    righteous: { name: '正道', bond: '护送灵药，客剑助阵，胜后赏25灵石', feud: '失信于宗门' },
    market: { name: '坊市', bond: '如期还债，货品减价10灵石', feud: '商盟拒赊，每件加价20灵石' },
    wild: { name: '山野', bond: '不扰古冢，下战得赏，深探风险降低', feud: '惊动守墓人，深探风险提高' },
  },

  diagnostics: {
    gateLeak: '第{node}节点阵门失血 {hp} 点：下次先蓄红封破甲或先退近怪',
    slowRed: '携 {count} 枚红封，均需 {avgSec} 秒才满：早补溢渡或双溢窍',
    nearSet: '已凑齐 {have}，仅差 {need} 便成联动：下趟留槽或跳过待它',
    unusedDantian: '满珠候机共 {sec} 秒，可点盘心提前释放剑雨',
    skippedLock: '后排 {enemy} 未被锁头放任施压：下次进战先点怪锁头',
    cloudsHeavy: '渡劫携 {clouds} 朵墨云，试试在坊市或灵泉散劫',
    overflowWaste: '整趟作废 {points} 点溢灵：早换顶位或配连环玉扣承接',
  },

  unlockReveal: '下趟历练已备好：{items}，即刻可入盘试手！',

  loadingTips: [
    '青瓷一阶、哑金二阶、朱砂三阶——颜色只看充能，不看高低。',
    '满三阶再溢出的灵气会滚向左右两邻，摆好顺位事半功倍。',
    '强敌亮起朱砂破绽时，亲点红封打断比硬扛省力得多。',
    '三选一不合盘面不妨点「跳过」，换灵石比硬塞更顺手。',
    '轻点上半屏即可打上锁头标，后排幡主最怕这一手。',
  ],
};
