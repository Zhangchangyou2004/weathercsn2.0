/* ==========================================================================
 * app.js —— 仿 MSN Weather 看板渲染逻辑（表现层）
 *
 * 数据契约：只读 window.WEATHER_DATA / window.WEATHER_EVENTS（由
 * fetch_weather.py 生成的 data.js 注入）。本文件不做任何 fetch /
 * XMLHttpRequest，所有数值都来自数据快照，缺失值统一渲染为「—」，
 * 保证页面上绝不出现 undefined / NaN。
 *
 * 交互约定：
 *   · 多页 Tab 应用：顶栏「实况/图表/指数/对比/气象事件」五个 Tab 由
 *     switchTab 统一切换 .app-page 面板（initTabs 绑定，激活面板走
 *     slideUpFade 入场动画）；切到「图表」页时重绘趋势折线（隐藏态宽度
 *     为 0，可见后才能测量），切回「实况」页时重算弧形时间轴坐标；
 *   · 城市对比行（renderCompare 输出 data-index）：点击 / Enter / 空格
 *     订阅行 → 该城升为当前城市（旧当前城市进订阅列表）；当前城市行
 *     → renderAll 全量重绘并跳转「图表」页；
 *   · 实况页弧形时间轴（updateArc）：按本地时刻 00:00→24:00 全天循环
 *     计算进度 (时*60+分)/1440，沿 SVG 弧线 getPointAtLength 定位
 *     #arcIcon（CSS 画太阳/月亮/云，只动 transform，0.5s 缓动），
 *     进度描边、当前时刻、距日出/日落提示同步；每 60s 心跳 + resize +
 *     城市切换时重算；
 *   · 气象事件页（renderEvents）：读 window.WEATHER_EVENTS（fetch_weather.py
 *     规则引擎按各城实况生成，每城 1-2 条），先按「当前城市置顶」稳定排序，
 *     再按分类芯片（全部/降雪/降雨/大风/气温/晴好）过滤渲染；卡片按 level
 *     着色（danger 红 / warning 琥珀 / info 蓝）；点击非当前城市的事件卡片
 *     → 切换该城数据、事件流立刻以该城置顶，「查看实况」按钮 → 切回实况页；
 *   · 城市选择为自定义毛玻璃下拉（initCitySelect）：触发器 + 滑出缩放菜单，
 *     支持点击外部关闭与键盘（Enter/空格/方向键/Esc）操作；
 *   · 城市切换只更换「当前城市数据源对象」并全量重绘（fadeIn 联动）；
 *   · 逐小时卡片的 9 个指标标签页（概览/降水/风速/湿度/云量/气压/紫外线/
 *     可见度/体感温度）为手动切换，无自动轮播；横向滚动靠左右箭头；
 *     标签页选择与横向滚动位置互不影响，城市切换时滚动回到起点、标签页保留；
 *   · 右上角按钮手动切换日夜间主题（深色 ↔ 浅色），偏好存入 localStorage；
 *     点击仅切换 html[data-theme]，颜色渐变交给 style.css 顶部全局
 *     transition（background-color/color/border-color 0.8s）原生渲染，
 *     无遮罩、无 DOM 动画、无计时器，连点安全；
 *   · 顶栏刷新按钮（initRefresh）向 Open-Meteo 并发抓取 100 城最新
 *     实况/预报/空气质量（城市清单取 CITY_COORDS 全集，与 city_codes.json
 *     一致），组装成与 data.js 相同结构后重绘并保留当前城市；首次进入
 *     仍读本地 data.js 快照（三层架构不变），手动刷新失败弹窗说明原因；
 *     另有打开页面 1 秒后的自动静默刷新（autoSilentRefresh）：成功覆盖
 *     全局变量并重绘 + console.log('自动刷新成功')，跨域/断网失败则静默
 *     吞掉异常、不在 UI 报错，继续用本地 data.js；
 *   · 生活指数卡片（renderTips）：按当前城市实况/预报/AQI 的规则引擎输出
 *     穿衣/出行/洗车/运动/防晒/晾晒 6 条建议，缺失字段显示「—」；
 *   · 动态气象背景 #sky-bg：只随城市切换更新（applySkyBackground），
 *     非降水时由 body 上的 is-day / is-night（昼夜）+ sky-*（七类天气）
 *     驱动纯 CSS 视觉，昼夜翻转由天空渐变/日月 opacity 过渡自然衔接；
 *     降水天气（WMO ≥ 51）强制移除昼夜类，改挂 is-precip +
 *     sky-overcast——灰蒙蒙阴天，日月星星全部熄灭；applyWind 把风速映射
 *     成云层漂移速度；星星由 JS 生成；雨/雪粒子由 createPrecip 统一生成
 *     （71→30 / 73→60 / ≥75→150）生成随机雪花粒子，雨雪互不干扰；
 *   · 各页卡片由 IntersectionObserver 滚动渐显（[data-reveal]）；
 *   · Footer 数据时效：距生成 >6h 追加黄色「数据较旧」、>24h 追加红色「已过期」。
 * ========================================================================== */

(function () {
  "use strict";
/* 终极强行覆盖样式，无视一切外部 CSS 和缓存 */
(function injectFixCSS() {
  var style = document.createElement('style');
  style.innerHTML = `
    #page-compare .page-body, #page-compare .layout, #page-compare .card-compare {
      display: block !important;
      width: 100% !important;
      max-width: 1200px !important;
      margin: 0 auto !important;
      padding: 20px !important;
      align-items: stretch !important; /* 打破 align-items: center 造成的挤压 */
    }
    #compareList {
      display: block !important;
      width: 100% !important;
    }
    .compare-row {
      display: flex !important;
      flex-direction: row !important;
      align-items: center !important;
      width: 100% !important;
      min-height: 80px !important;
      padding: 10px 24px !important;
      margin-bottom: 12px !important;
      background: rgba(255, 255, 255, 0.05) !important;
      border: 1px solid rgba(255, 255, 255, 0.1) !important;
      border-radius: 12px !important;
      box-sizing: border-box !important;
      cursor: pointer !important;
    }
    .compare-row:hover {
      background: rgba(255, 255, 255, 0.1) !important;
      transform: translateX(6px) !important;
    }
    .compare-name {
      width: 120px !important;
      font-size: 20px !important;
      font-weight: bold !important;
      color: #fff !important;
      text-align: left !important;
    }
    .compare-cell {
      flex: 1 !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: center !important;
    }
    .compare-labels {
      display: flex !important;
      justify-content: space-between !important;
      width: 100% !important;
      font-size: 14px !important;
      color: #aaa !important;
      margin-bottom: 6px !important;
    }
    .compare-track {
      position: relative !important;
      width: 100% !important;
      height: 10px !important;
      background: rgba(255, 255, 255, 0.1) !important;
      border-radius: 5px !important;
    }
    .compare-bar {
      position: absolute !important;
      height: 100% !important;
      background: linear-gradient(90deg, #3b82f6, #60a5fa) !important;
      border-radius: 5px !important;
    }
    /* 订阅城市入口条 */
    .compare-subscribe {
      display: flex !important;
      flex-wrap: wrap !important;
      align-items: center !important;
      gap: 10px !important;
      margin: 0 24px 18px !important;
      font-size: 15px !important;
      color: var(--text-dim) !important;
    }
    #compareSubscribeBtn { max-width: 180px !important; }
    .compare-sub-hint { font-size: 13px !important; color: var(--accent) !important; }
    /* 已订阅卡片的移除按钮（定位城市不渲染此按钮） */
    .compare-remove {
      align-self: flex-start !important;
      flex-shrink: 0 !important;
      margin-left: 12px !important;
      width: 26px !important;
      height: 26px !important;
      padding: 0 !important;
      line-height: 22px !important;
      border-radius: 50% !important;
      border: 1px solid rgba(255, 255, 255, 0.2) !important;
      background: rgba(255, 255, 255, 0.08) !important;
      color: var(--text-dim) !important;
      font-size: 16px !important;
      cursor: pointer !important;
    }
    .compare-remove:hover { background: rgba(255, 107, 94, 0.25) !important; color: #fff !important; }
  `;
  document.head.appendChild(style);
})();
  var DATA = window.WEATHER_DATA;
  var META = window.WEATHER_META;
  // 最近一次单城实时刷新成功的时刻（仅供页脚右侧展示）。
  // 绝不回写 WEATHER_META ——基准快照时间只认 data.js 的 generated_at_local
  var lastLiveUpdateTime = null;
  var REDUCED = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var THEME_KEY = "weathermsn-theme";

  // 用户最近一次选择的城市名（renderAll 每次都会更新）；自动刷新后据此
  // 恢复城市，避免后台刷新把用户手动切到的城市冲回旧城市
  var userSelectedCityName = null;
  var currentLocatedCity = "";   // 浏览器定位到的城市名（空串 = 尚未定位成功）

  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];

  /* ------------------------------------------------------------------
   * WMO 天气代码 → 中文映射（覆盖全部主要代码；映射不到回退「未知」）
   * ------------------------------------------------------------------ */
  var WMO_TEXT = {
    0: "晴", 1: "多云", 2: "阴", 3: "阴",
    45: "雾", 48: "雾凇",
    51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨",
    56: "冻毛毛雨", 57: "冻毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "冻雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
    80: "阵雨", 81: "阵雨", 82: "强阵雨", 85: "阵雪", 86: "阵雪",
    95: "雷阵雨", 96: "雷阵雨伴冰雹", 99: "雷阵雨伴冰雹"
  };

  var WIND_DIRS = ["北风", "东北风", "东风", "东南风", "南风", "西南风", "西风", "西北风"];

  /* ------------------------------------------------------------------
   * 实时刷新（initRefresh）用 Open-Meteo 接口与城市坐标。
   * 坐标与 fetch_weather.py 使用的 city_codes.json 保持一致；
   * 实时数据是「手动点击刷新才发起」的增强能力，首次加载仍走本地
   * data.js 快照，三层架构不变。
   * ------------------------------------------------------------------ */
  var LIVE_FORECAST_URL =
    "https://api.open-meteo.com/v1/forecast" +
    "?latitude={lat}&longitude={lon}" +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,surface_pressure,visibility,uv_index,weather_code,wind_speed_10m,wind_direction_10m,dew_point_2m" +
    "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,uv_index,wind_speed_10m,relative_humidity_2m,visibility,cloud_cover,surface_pressure,apparent_temperature" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset" +
    "&timezone=Asia%2FShanghai&forecast_days=7&forecast_hours=24";

  var LIVE_AIR_URL =
    "https://air-quality-api.open-meteo.com/v1/air-quality" +
    "?latitude={lat}&longitude={lon}" +
    "&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide" +
    "&timezone=Asia%2FShanghai";

  /* Bmob 云数据库（众包）：city_weather 表存 { cityName, weatherJSON } */
  var BMOB_APP_ID = "3903c5a9635eb4f959138bc8c1aab74d";
  var BMOB_API_KEY = "fc7c77a1e3687c46f5375c4b11749992";
  var BMOB_CLASSES_URL = "https://api.bmobcloud.com/1/classes/city_weather";
  /* VIP 卡密表：仅做 key 精确匹配查询（密钥本身只存在 Bmob，不写进前端代码） */
  var BMOB_AUTH_URL = "https://api.bmobcloud.com/1/classes/auth_key";
  var BMOB_HEADERS = {
    "Content-Type": "application/json",
    "X-Bmob-Application-Id": BMOB_APP_ID,
    "X-Bmob-REST-API-Key": BMOB_API_KEY
  };

  /* Bmob JS SDK 实例（可选）：脚本没加载 / 初始化失败时为 null，
     uploadCityWeather 自动降级走 REST 通道，页面与数据展示不受影响 */
  var bmobSdk = null;
  if (typeof Bmob !== "undefined" && Bmob && typeof Bmob.Query === "function") {
    try {
      Bmob.initialize(BMOB_API_KEY);
      bmobSdk = Bmob;
    } catch (e) {
      bmobSdk = null;
    }
  }

  var CITY_COORDS = {
    "北京": [39.9042, 116.4074],
    "上海": [31.2304, 121.4737],
    "广州": [23.1291, 113.2644],
    "深圳": [22.5431, 114.0579],
    "杭州": [30.2741, 120.1551],
    "南京": [32.0603, 118.7969],
    "成都": [30.5728, 104.0668],
    "重庆": [29.5630, 106.5516],
    "武汉": [30.5928, 114.3055],
    "西安": [34.3416, 108.9398],
    "天津": [39.3434, 117.3616],
    "长沙": [28.2282, 112.9388],
    "郑州": [34.7466, 113.6254],
    "昆明": [24.8801, 102.8329],
    "青岛": [36.0671, 120.3826],
    "厦门": [24.4798, 118.0894],
    "三亚": [18.2528, 109.5119],
    "哈尔滨": [45.8038, 126.5349],
    "乌鲁木齐": [43.8256, 87.6168],
    "拉萨": [29.6520, 91.1721],
    "阿勒泰": [47.85, 88.13],
    "苏州": [31.2989, 120.5853],
    "无锡": [31.4912, 120.3119],
    "宁波": [29.8683, 121.5440],
    "佛山": [23.0215, 113.1214],
    "东莞": [23.0207, 113.7518],
    "沈阳": [41.8057, 123.4315],
    "大连": [38.9140, 121.6147],
    "福州": [26.0745, 119.2965],
    "泉州": [24.8741, 118.6757],
    "南昌": [28.6820, 115.8579],
    "贵阳": [26.6470, 106.6302],
    "太原": [37.8706, 112.5489],
    "石家庄": [38.0428, 114.5149],
    "唐山": [39.6305, 118.1802],
    "秦皇岛": [39.9354, 119.5996],
    "保定": [38.8740, 115.4646],
    "承德": [40.9510, 117.9634],
    "张家口": [40.8244, 114.8875],
    "大同": [40.0768, 113.3001],
    "呼和浩特": [40.8424, 111.7490],
    "包头": [40.6571, 109.8403],
    "长春": [43.8171, 125.3235],
    "吉林": [43.8378, 126.5494],
    "延吉": [42.9068, 129.5089],
    "大庆": [46.5890, 125.1038],
    "牡丹江": [44.5519, 129.6332],
    "漠河": [52.9722, 122.5386],
    "徐州": [34.2618, 117.1848],
    "常州": [31.8106, 119.9741],
    "南通": [31.9803, 120.8948],
    "扬州": [32.3942, 119.4127],
    "连云港": [34.5967, 119.2216],
    "温州": [27.9938, 120.6994],
    "嘉兴": [30.7467, 120.7555],
    "绍兴": [30.0023, 120.5810],
    "金华": [29.0789, 119.6472],
    "舟山": [29.9853, 122.2072],
    "合肥": [31.8206, 117.2272],
    "芜湖": [31.3526, 118.4331],
    "黄山": [29.7147, 118.3376],
    "漳州": [24.5130, 117.6471],
    "武夷山": [27.7566, 118.0353],
    "九江": [29.7051, 116.0019],
    "景德镇": [29.2687, 117.1784],
    "济南": [36.6512, 117.1201],
    "烟台": [37.4638, 121.4479],
    "威海": [37.5131, 122.1204],
    "泰安": [36.2001, 117.0876],
    "洛阳": [34.6197, 112.4540],
    "开封": [34.7972, 114.3076],
    "南阳": [32.9907, 112.5283],
    "宜昌": [30.6919, 111.2865],
    "襄阳": [32.0090, 112.1226],
    "张家界": [29.1170, 110.4792],
    "珠海": [22.2710, 113.5767],
    "惠州": [23.1116, 114.4161],
    "汕头": [23.3535, 116.6819],
    "南宁": [22.8170, 108.3665],
    "桂林": [25.2736, 110.2900],
    "北海": [21.4812, 109.1199],
    "海口": [20.0440, 110.1990],
    "绵阳": [31.4675, 104.6796],
    "乐山": [29.5521, 103.7654],
    "九寨沟": [33.2600, 104.2360],
    "遵义": [27.7254, 106.9272],
    "大理": [25.6065, 100.2676],
    "丽江": [26.8550, 100.2277],
    "西双版纳": [22.0017, 100.7975],
    "宝鸡": [34.3617, 107.2370],
    "延安": [36.5853, 109.4898],
    "兰州": [36.0611, 103.8343],
    "敦煌": [40.1421, 94.6619],
    "西宁": [36.6171, 101.7782],
    "银川": [38.4872, 106.2309],
    "喀什": [39.4677, 75.9938],
    "伊宁": [43.9095, 81.2779],
    "吐鲁番": [42.9513, 89.1895],
    "日喀则": [29.2670, 88.8806],
    "林芝": [29.6490, 94.3614],
    "哈密": [42.8192, 93.5152],
    "昌吉": [44.0144, 87.3082],
    "克拉玛依": [45.5798, 84.8892],
    "库尔勒": [41.7258, 86.1746],
    "阿克苏": [41.1707, 80.2606],
    "石河子": [44.3054, 86.0804],
    "阿图什": [39.7161, 76.1684],
    "博乐": [44.9058, 82.0747],
    "塔城": [46.7463, 82.9857],
    "和田": [37.1143, 79.9225],
    "库车": [41.7179, 82.9626],
    "新源": [43.4347, 83.2611],
    "莎车": [38.4162, 77.2406],
    "奇台": [44.0226, 89.5913],
    "奎屯": [44.4236, 84.9036],
    "五家渠": [44.1679, 87.5263],
    "阿拉尔": [40.5479, 81.2805],
    "图木舒克": [39.8686, 79.0735],
    "北屯": [47.3547, 87.8247],
    "铁门关": [41.8272, 85.6694],
    "双河": [44.8405, 82.3536]
  };

  /* 城市名 → 拼音首字母（121 城手工映射，不引入拼音库；
     表外城市归入 "#" 组）。用于城市选择面板的 A-Z 分组。 */
  var CITY_INITIALS = {
    "阿勒泰": "A", "阿克苏": "A", "阿图什": "A", "阿拉尔": "A",
    "北京": "B", "保定": "B", "包头": "B", "北海": "B", "宝鸡": "B", "博乐": "B", "北屯": "B",
    "成都": "C", "重庆": "C", "长沙": "C", "承德": "C", "长春": "C", "常州": "C", "昌吉": "C",
    "大连": "D", "东莞": "D", "大同": "D", "大庆": "D", "大理": "D", "敦煌": "D",
    "佛山": "F", "福州": "F",
    "广州": "G", "贵阳": "G", "桂林": "G",
    "杭州": "H", "哈尔滨": "H", "呼和浩特": "H", "合肥": "H", "黄山": "H",
    "惠州": "H", "海口": "H", "哈密": "H", "和田": "H",
    "吉林": "J", "嘉兴": "J", "金华": "J", "九江": "J", "景德镇": "J", "济南": "J",
    "九寨沟": "J",
    "昆明": "K", "开封": "K", "喀什": "K", "克拉玛依": "K", "库尔勒": "K", "库车": "K", "奎屯": "K",
    "拉萨": "L", "连云港": "L", "洛阳": "L", "乐山": "L", "丽江": "L", "兰州": "L", "林芝": "L",
    "牡丹江": "M", "漠河": "M", "绵阳": "M",
    "南京": "N", "宁波": "N", "南昌": "N", "南通": "N", "南阳": "N", "南宁": "N",
    "青岛": "Q", "泉州": "Q", "秦皇岛": "Q", "奇台": "Q",
    "日喀则": "R",
    "上海": "S", "深圳": "S", "三亚": "S", "苏州": "S", "沈阳": "S", "石家庄": "S",
    "唐山": "S", "绍兴": "S", "汕头": "S", "石河子": "S", "莎车": "S", "双河": "S",
    "天津": "T", "太原": "T", "泰安": "T", "吐鲁番": "T", "塔城": "T", "图木舒克": "T", "铁门关": "T",
    "武汉": "W", "乌鲁木齐": "W", "无锡": "W", "温州": "W", "芜湖": "W", "武夷山": "W",
    "威海": "W", "五家渠": "W",
    "西安": "X", "厦门": "X", "徐州": "X", "襄阳": "X", "西双版纳": "X", "西宁": "X", "新源": "X",
    "烟台": "Y", "延吉": "Y", "扬州": "Y", "宜昌": "Y", "延安": "Y", "银川": "Y",
    "伊宁": "Y",
    "郑州": "Z", "张家口": "Z", "舟山": "Z", "漳州": "Z", "张家界": "Z", "珠海": "Z",
    "遵义": "Z"
  };

  /** 城市名 → DATA 下标；不存在返回 -1。 */
  function findCityIndex(name) {
    for (var i = 0; i < DATA.length; i++) {
      if (DATA[i] && DATA[i].name === name) { return i; }
    }
    return -1;
  }

  /* ------------------------------------------------------------------
   * 内联 SVG 图标（本地常量，无外部资源，断网可用）
   * ------------------------------------------------------------------ */
  var CLOUD = '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="#9fb0c8"/>';
  var CLOUD_BACK = '<path d="M17 8.5h-1a7 7 0 1 0-7.4 9.5H17a4.6 4.6 0 0 0 0-9.5z" fill="#77839a"/>';
  var RAIN_LINES =
    '<line x1="9.6" y1="20.6" x2="8.2" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
    '<line x1="12.6" y1="20.6" x2="11.2" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
    '<line x1="15.6" y1="20.6" x2="14.2" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>';
  var SNOW_DOTS =
    '<circle cx="9.6" cy="22" r="1.3" fill="#dbe7ff"/>' +
    '<circle cx="12.8" cy="22.9" r="1.3" fill="#dbe7ff"/>' +
    '<circle cx="16" cy="22" r="1.3" fill="#dbe7ff"/>';

  var ICONS = {
    sun: '<svg class="wi" viewBox="0 0 24 24">' +
      '<circle cx="12" cy="12" r="4.2" fill="#fbbf24"/>' +
      '<g stroke="#fbbf24" stroke-width="1.6" stroke-linecap="round">' +
      '<line x1="12" y1="2.2" x2="12" y2="4.6"/><line x1="12" y1="19.4" x2="12" y2="21.8"/>' +
      '<line x1="2.2" y1="12" x2="4.6" y2="12"/><line x1="19.4" y1="12" x2="21.8" y2="12"/>' +
      '<line x1="5.1" y1="5.1" x2="6.8" y2="6.8"/><line x1="17.2" y1="17.2" x2="18.9" y2="18.9"/>' +
      '<line x1="5.1" y1="18.9" x2="6.8" y2="17.2"/><line x1="17.2" y1="6.8" x2="18.9" y2="5.1"/>' +
      '</g></svg>',
    partly: '<svg class="wi" viewBox="0 0 24 24">' +
      '<circle cx="9" cy="8" r="3.1" fill="#fbbf24"/>' +
      '<g stroke="#fbbf24" stroke-width="1.5" stroke-linecap="round">' +
      '<line x1="9" y1="2.6" x2="9" y2="4.4"/><line x1="3.4" y1="8" x2="5.2" y2="8"/>' +
      '</g>' +
      '<g transform="translate(3 3.6) scale(0.86)">' + CLOUD + '</g></svg>',
    cloud: '<svg class="wi" viewBox="0 0 24 24">' + CLOUD + '</svg>',
    overcast: '<svg class="wi" viewBox="0 0 24 24">' +
      '<g transform="translate(1.5 2.6) scale(0.85)">' + CLOUD_BACK + '</g>' +
      CLOUD + '</svg>',
    fog: '<svg class="wi" viewBox="0 0 24 24">' +
      '<g transform="translate(2.5 0.5) scale(0.78)">' + CLOUD + '</g>' +
      '<line x1="6" y1="18.6" x2="18" y2="18.6" stroke="#9fb0c8" stroke-width="1.6" stroke-linecap="round"/>' +
      '<line x1="8.5" y1="21.2" x2="17" y2="21.2" stroke="#9fb0c8" stroke-width="1.6" stroke-linecap="round"/>' +
      '</svg>',
    drizzle: '<svg class="wi" viewBox="0 0 24 24">' + CLOUD +
      '<line x1="10.4" y1="20.8" x2="10.4" y2="23.2" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="14.2" y1="20.8" x2="14.2" y2="23.2" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>',
    rain: '<svg class="wi" viewBox="0 0 24 24">' + CLOUD + RAIN_LINES + '</svg>',
    snow: '<svg class="wi" viewBox="0 0 24 24">' + CLOUD + SNOW_DOTS + '</svg>',
    shower: '<svg class="wi" viewBox="0 0 24 24">' + CLOUD +
      '<line x1="8.4" y1="20.6" x2="7" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="11.3" y1="20.6" x2="9.9" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="14.2" y1="20.6" x2="12.8" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="17.1" y1="20.6" x2="15.7" y2="23.4" stroke="#7cb3ff" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>',
    thunder: '<svg class="wi" viewBox="0 0 24 24">' +
      '<g transform="translate(0 -0.8)">' + CLOUD + '</g>' +
      '<path d="M12.6 18.6 10.7 22h2.4l-1.6 2.4 3.2-4h-2.4z" fill="#f59e0b"/></svg>'
  };

  /* 指标标签页的小图标（跟随主题文字色，用 currentColor 描边） */
  var METRIC_ICONS = {
    precip: '<svg class="mi" viewBox="0 0 24 24"><path d="M12 2.7c-3 4.4-6 7.9-6 11.3a6 6 0 0 0 12 0C18 10.6 15 7.1 12 2.7Z" fill="#4f9dff"/></svg>',
    wind: '<svg class="mi" viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none">' +
      '<line x1="3" y1="8" x2="15" y2="8"/><line x1="17.5" y1="8" x2="21" y2="8"/>' +
      '<line x1="3" y1="12.5" x2="18" y2="12.5"/><line x1="3" y1="17" x2="12" y2="17"/>' +
      '<line x1="15" y1="17" x2="18" y2="17"/></g>' +
      '<path d="M15 6.8a2.2 2.2 0 1 1 2.4 2.2M18 10.7a2.4 2.4 0 1 1 2.6 2.4M12 15.8a2.2 2.2 0 1 1 2.4 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    humidity: '<svg class="mi" viewBox="0 0 24 24"><path d="M12 2.7c-3 4.4-6 7.9-6 11.3a6 6 0 0 0 12 0C18 10.6 15 7.1 12 2.7Z" fill="currentColor"/></svg>',
    cloud: '<svg class="mi" viewBox="0 0 24 24"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/></svg>',
    pressure: '<svg class="mi" viewBox="0 0 24 24">' +
      '<circle cx="12" cy="13" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '<line x1="12" y1="13" x2="16.6" y2="7.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
      '<circle cx="12" cy="13" r="1.6" fill="currentColor"/></svg>',
    uv: '<svg class="mi" viewBox="0 0 24 24">' +
      '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '<g stroke="currentColor" stroke-width="1.7" stroke-linecap="round">' +
      '<line x1="12" y1="2.6" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="21.4"/>' +
      '<line x1="2.6" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="21.4" y2="12"/>' +
      '<line x1="5.4" y1="5.4" x2="7.1" y2="7.1"/><line x1="16.9" y1="16.9" x2="18.6" y2="18.6"/>' +
      '<line x1="5.4" y1="18.6" x2="7.1" y2="16.9"/><line x1="16.9" y1="7.1" x2="18.6" y2="5.4"/>' +
      '</g></svg>',
    visibility: '<svg class="mi" viewBox="0 0 24 24">' +
      '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '<circle cx="12" cy="12" r="2.8" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    feels: '<svg class="mi" viewBox="0 0 24 24">' +
      '<path d="M10 4.5a2 2 0 0 1 4 0v8.6a4 4 0 1 1-4 0Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>' +
      '<circle cx="12" cy="17.5" r="2" fill="currentColor"/></svg>'
  };

  var DROP = '<svg class="drop" viewBox="0 0 12 12">' +
    '<path d="M6 1.5C4.5 3.8 3 5.6 3 7.4a3 3 0 0 0 6 0C9 5.6 7.5 3.8 6 1.5Z" fill="#5aa2ff"/></svg>';

  /* ------------------------------------------------------------------
   * 动态气象背景：WMO 代码 → 七类天气 + 昼夜判定
   * JS 只负责给 <body> 增删 is-day / is-night（昼夜互斥）+ sky-*（天气）
   * 类，并把太阳/月亮的天幕位置写成 #sky-bg 上的 CSS 变量；视觉
   * （渐变/云/雨/雾/闪电/星星）由这些类派生，雨雪粒子由 createPrecip
   * 生成。缺 weatherCode 回退 partly，绝无 undefined。
   * ------------------------------------------------------------------ */
  var SKY_MAP = {
    0: "clear",
    1: "partly",
    2: "cloudy", 3: "cloudy",
    45: "fog", 48: "fog",
    51: "rain", 53: "rain", 55: "rain", 56: "rain", 57: "rain",
    61: "rain", 63: "rain", 65: "rain", 66: "rain", 67: "rain",
    71: "snow", 73: "snow", 75: "snow", 77: "snow",
    80: "rain", 81: "rain", 82: "rain",
    85: "snow", 86: "snow",
    95: "thunder", 96: "thunder", 99: "thunder"
  };
  var SKY_CLASSES = ["sky-clear", "sky-partly", "sky-cloudy", "sky-fog",
    "sky-rain", "sky-snow", "sky-thunder"];
  // 有雨雪粒子的天气类型：kind 未变时沿用现有粒子，不重建 DOM
  var SKY_PRECIP_KINDS = { rain: true, snow: true, thunder: true };
  // 天气签名锁：特征（昼夜 + 天气类型 + 是否降水）没变就整段跳过，粒子不重置
  var lastSkySignature = "";

  /** '07:11' → 分钟数；格式不对返回 null（调用方走 6:00/18:00 兜底）。 */
  function parseHM(str) {
    if (str === null || str === undefined || str === "") { return null; }
    var m = /^(\d{1,2}):(\d{2})/.exec(String(str));
    if (!m) { return null; }
    var h = Number(m[1]);
    var mi = Number(m[2]);
    if (h > 23 || mi > 59) { return null; }
    return h * 60 + mi;
  }

  /** 天幕上太阳/月亮的位置：x 沿弧线从 hero 面板右缘外侧扫到 96vw，
      y 沿正弦弧线抬升再落下。起点不再写死 40vw——实测 hero 面板右缘
      占视口宽的百分比再加 3vw 呼吸间距，于是无论实况页是 1fr:2fr（宽
      桌面）还是 1fr:1fr（窄桌面）双栏，弧线都完整落在右侧天空视窗内、
      不被 hero 面板遮挡；面板不可测时回退 40vw。y 保持 18%~52% 视口高
      不变。返回 vw/vh——CSS 用 translate3d() 定位并做 1.2s 过渡，
      满足「动画只动 transform / opacity、不碰 left/top」的约束。 */
  function skyArcX(p) {
    var t = Math.max(0, Math.min(1, p));
    var start = 40;
    var panel = document.querySelector(".hero-panel");
    if (panel && window.innerWidth > 0) {
      var r = panel.getBoundingClientRect();
      if (r.width > 10) { start = (r.right / window.innerWidth) * 100 + 3; }
    }
    start = Math.max(36, Math.min(62, start));
    return (start + t * (96 - start)).toFixed(1) + "vw";
  }
  function skyArcY(p) {
    var t = Math.max(0, Math.min(1, p));
    return (52 - Math.sin(t * Math.PI) * 34).toFixed(1) + "vh";
  }

  /** 昼夜判定：优先用该城日出日落，缺失时回退本地 6:00–18:00。 */
  function isDaytime(city) {
    var d = (city && city.daily) || {};
    var sunrise = parseHM(d.sunrise && d.sunrise[0]);
    var sunset = parseHM(d.sunset && d.sunset[0]);
    if (sunrise === null) { sunrise = 6 * 60; }   // 缺失时 fallback 6:00
    if (sunset === null) { sunset = 18 * 60; }    // 缺失时 fallback 18:00

    var now = new Date();
    var minutes = now.getHours() * 60 + now.getMinutes();
    return minutes >= sunrise && minutes < sunset;
  }

  /** 用当前城市的日出日落 + 本地时间算出昼夜与天体位置。 */
  function skyState(city) {
    var d = (city && city.daily) || {};
    var sunrise = parseHM(d.sunrise && d.sunrise[0]);
    var sunset = parseHM(d.sunset && d.sunset[0]);
    if (sunrise === null) { sunrise = 6 * 60; }   // 缺失时 fallback 6:00
    if (sunset === null) { sunset = 18 * 60; }    // 缺失时 fallback 18:00

    var now = new Date();
    var minutes = now.getHours() * 60 + now.getMinutes();
    var isDay = isDaytime(city);

    var daySpan = sunset - sunrise;
    var sunP = daySpan > 0 ? (minutes - sunrise) / daySpan : 0;

    // 月亮：从日落到次日日出的整段夜间弧线（跨午夜归一化）
    var nightSpan = sunrise + 1440 - sunset;
    var moonP = minutes >= sunset
      ? (minutes - sunset) / nightSpan
      : (minutes + 1440 - sunset) / nightSpan;

    return {
      isDay: isDay,
      sunX: skyArcX(sunP),
      sunY: skyArcY(sunP),
      moonX: skyArcX(moonP),
      moonY: skyArcY(moonP)
    };
  }

  /** 雨/雪/雷判定（WMO 代码 ≥ 51）：命中即「降水天气」，
      背景无昼夜之分——灰蒙蒙阴天 + 日月星星全部熄灭。 */
  function isPrecipCode(code) {
    if (typeof code !== "number") { return false; }
    return code >= 51 && code <= 99;
  }

  /**
   * 背景总入口：只由城市切换（renderAll）调用，与卡片/标签页状态无关。
   * 降水天气（weatherCode ≥ 51）：强制移除 is-day / is-night，改挂
   * is-precip + sky-overcast——灰蒙蒙阴天，日月星星全部熄灭，雨/雪/雷
   * 各自的动画层仍由 sky-rain / sky-snow / sky-thunder 显隐；
   * 非降水：按日出日落互斥挂 is-day / is-night，昼夜翻转由 CSS 天空
   * 渐变（2.5s）与日月 opacity 交叉淡入淡出自然衔接，无全屏遮罩。
   */
  function applySkyBackground(city) {
    var body = document.body;

    if (!city) {   // 无数据：清空天气类，保持 CSS 默认（夜间晴空）渐变
      lastSkySignature = "";
      SKY_CLASSES.forEach(function (cls) { body.classList.remove(cls); });
      body.classList.remove("is-day", "is-night", "is-precip", "sky-overcast");
      return;
    }

    var cur = city.current || {};
    var code = typeof cur.weatherCode === "number" ? cur.weatherCode : null;
    var speed = typeof cur.windSpeed === "number" ? cur.windSpeed : 0;
    // 大风（>20km/h）且非降水（code < 51）：强制按阴天渲染，
    // 避免晴天/多云的大风天出现满屏斜线雨丝
    if (speed > 20 && (typeof code !== "number" || code < 51)) { code = 3; }
    var kind = SKY_MAP[code] || "partly";   // 缺失/未知代码 → 多云兜底
    var s = skyState(city);

    // 天体坐标只写 CSS 变量，不碰类名与粒子：窗口缩放/切页时仍需按新的
    // hero 宽度重定位日月，因此放在签名锁外，保证不会触发粒子重建
    var bg = document.getElementById("sky-bg");
    if (bg) {
      bg.style.setProperty("--sun-x", s.sunX);
      bg.style.setProperty("--sun-y", s.sunY);
      bg.style.setProperty("--moon-x", s.moonX);
      bg.style.setProperty("--moon-y", s.moonY);
    }

    // 全局签名锁：昼夜/天气/降水特征完全没变（静默刷新、切页、原地换数据）
    // 直接 return，class 与粒子 DOM 一律不碰，让正在下的雨雪继续跑
    var sig = isDaytime(city) + "_" + kind + "_" + isPrecipCode(code);
    if (sig === lastSkySignature) { return; }
    lastSkySignature = sig;

    // 先抓旧天气类：签名变了但 kind 未变（如昼夜翻转）时，粒子仍不重建
    var oldKind = "";
    SKY_CLASSES.forEach(function (cls) {
      if (body.classList.contains(cls)) { oldKind = cls; }
    });
    SKY_CLASSES.forEach(function (cls) { body.classList.remove(cls); });
    body.classList.remove("is-day", "is-night", "is-precip", "sky-overcast");

    if (isPrecipCode(code)) {
      // 降水：没有昼夜，直接灰蒙蒙阴天
      body.classList.add("sky-" + kind, "is-precip", "sky-overcast");
    } else {
      body.classList.add("sky-" + kind, s.isDay ? "is-day" : "is-night");
    }

    // 天气粒子统一由 createPrecip 接管两层 .sky-precip：
    // 雨 120 条细长雨丝；雪按雪量分级（71 小雪 30 / 73 中雪 60 / 75+ 大雪 150）；
    // 其余天气（含雷暴以外的非降水）清空粒子。
    // 天气类型未变（如仍为 sky-snow）时跳过重建，让正在下的雪花继续飘落；
    // 非降水类型仍走一次 createPrecip(0)，顺带清掉切走的旧粒子。
    var kindChanged = oldKind !== "sky-" + kind;
    if (kindChanged || !SKY_PRECIP_KINDS[kind]) {
      if (kind === "rain") {
        createPrecip(120, "rain");
      } else if (kind === "snow") {
        createPrecip(snowCountFor(typeof code === "number" ? code : 71), "snow");
      } else {
        createPrecip(0);
      }
    }
  }

  /** 雪量分级：WMO 73 中雪 60 颗；75 及以上（大雪/暴雪/阵雪）150 颗；
      其余雪代码（71 小雪、77 米雪等）30 颗。 */
  function snowCountFor(code) {
    if (code === 73) { return 60; }
    if (code >= 75) { return 150; }
    return 30;
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  /**
   * 雨/雪粒子统一入口（仅由 applySkyBackground 调用；count=0 时清空）。
   *   type === "rain" → count 条细长雨丝 .rain-particle（--x 0~100vw、
   *                     --delay 0~1.5s、--duration 0.6~1.2s、--drift ±20px）；
   *   type === "snow" → 复用原雪花参数（.snow-particle，按雪量分级）。
   * 先在两层 .sky-precip 内清空旧粒子再重建，幂等、不叠加。
   */
  function createPrecip(count, type) {
    var layers = document.querySelectorAll(".sky-precip");

    // 先清空旧粒子（雨丝 + 雪花都清，幂等：城市切换不会叠加）
    Array.prototype.forEach.call(layers, function (layer) {
      Array.prototype.forEach.call(
        layer.querySelectorAll(".snow-particle, .rain-particle"),
        function (p) { p.remove(); }
      );
    });
    if (!count || !layers.length) { return; }

    if (type === "rain") {
      var rain = "";
      for (var r = 0; r < count; r++) {
        rain += '<i class="rain-particle" style="--x:' + rand(-5, 105).toFixed(1) +
          "vw;--delay:" + rand(0, 1.5).toFixed(2) +
          "s;--duration:" + rand(0.6, 1.2).toFixed(2) +
          "s;--drift:" + rand(-20, 20).toFixed(0) + 'px"></i>';
      }
      layers[0].insertAdjacentHTML("beforeend", rain);
      return;
    }

    // 雪：沿用原分级参数（heavy → 大雪，moderate → 中雪，其余小雪）
    var heavy = count >= 150;
    var moderate = count === 60;
    var farCount = layers.length > 1 ? Math.round(count * 0.4) : 0;

    function snowParticle(isFar) {
      var size = heavy ? rand(4, 6) : (moderate ? rand(3, 5) : rand(2, 4));
      var duration = heavy ? rand(3, 6) : (moderate ? rand(5, 8) : rand(8, 12));
      var drift;
      if (heavy) { drift = rand(100, 200); }
      else if (moderate) { drift = rand(40, 90); }
      else { drift = rand(-20, 20); }
      if (drift > 20 && Math.random() < 0.5) { drift = -drift; }
      if (isFar) {
        size *= 0.55;      // 远层更小
        duration *= 1.5;   // 远层更慢（透视）
      } else {
        size *= 1.15;      // 近层稍大
      }
      return '<i class="snow-particle" style="--x:' + rand(0, 100).toFixed(1) +
        "vw;--delay:" + rand(0, 5).toFixed(2) +
        "s;--duration:" + duration.toFixed(2) +
        "s;--drift:" + drift.toFixed(0) +
        "px;--size:" + size.toFixed(1) + 'px"></i>';
    }

    var far = "";
    for (var i = 0; i < farCount; i++) { far += snowParticle(true); }
    (layers[1] || layers[0]).insertAdjacentHTML("beforeend", far);

    var near = "";
    for (var j = farCount; j < count; j++) { near += snowParticle(false); }
    layers[0].insertAdjacentHTML("beforeend", near);
  }

  /**
   * 云层随风速流动（B2）：windSpeed(km/h) → --cloud-duration = clamp(40,
   * 180 - speed*2.2, 180) 秒，写入 <html>。风速越大周期越短、云飘得越快；
   * 风速缺失按 10km/h 兜底。变量变化时 CSS 动画自动以新周期运行。
   */
  function applyWind(city) {
    var cur = (city && city.current) || {};
    var speed = typeof cur.windSpeed === "number" ? cur.windSpeed : 10;
    var duration = Math.min(180, Math.max(40, 180 - speed * 2.2));
    document.documentElement.style.setProperty("--cloud-duration", duration.toFixed(1) + "s");
  }

  /**
   * 夜空星星（B3）：生成 50（≤60）颗 .star，每颗写入递增 --i 与随机
   * --s（1.5~2.5px 大小），CSS 用 calc(var(--i) * .35s) 的 animation-delay
   * 错峰闪烁。白天由 CSS（--stars-opacity:0）整体隐藏。
   */
  function initStars() {
    var box = document.querySelector(".sky-stars");
    if (!box) { return; }
    box.innerHTML = "";   // 幂等：空态恢复后重复调用不会叠加星星
    var COUNT = 50;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < COUNT; i++) {
      var s = document.createElement("i");
      s.className = "star";
      s.style.setProperty("--i", String(i));
      s.style.setProperty("--s", (1.5 + Math.random()).toFixed(2) + "px");
      s.style.left = (Math.random() * 100).toFixed(2) + "%";
      s.style.top = (Math.random() * 72).toFixed(2) + "%";
      frag.appendChild(s);
    }
    box.appendChild(frag);
  }

  /**
   * 滚动渐显（B5）：[data-reveal] 卡片进入视口时加 .is-visible。
   * 同组（同一父容器）卡片按顺序写入 --i，CSS 以 calc(var(--i) * 90ms)
   * 错峰；threshold 0.15 + rootMargin 底部收缩 10% 让触发点更靠里。
   */
  function initReveal() {
    var items = Array.prototype.slice.call(document.querySelectorAll("[data-reveal]"));
    if (!items.length) { return; }

    // 按父容器分组写 --i：同组卡片依次错峰；用 Map 而不是普通对象，
    // 否则 parentNode 会被字符串化、不同容器混成同一组
    var groups = new Map();
    items.forEach(function (el) {
      if (!groups.has(el.parentNode)) { groups.set(el.parentNode, []); }
      groups.get(el.parentNode).push(el);
    });
    groups.forEach(function (list) {
      list.forEach(function (el, idx) {
        el.style.setProperty("--i", String(idx));
      });
    });

    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("is-visible");
          io.unobserve(en.target);   // 渐显只发生一次，滚动不再重复触发
        }
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -10% 0px" });

    items.forEach(function (el) { io.observe(el); });
  }

  /* ------------------------------------------------------------------
   * 小工具
   * ------------------------------------------------------------------ */
  function $(sel) { return document.querySelector(sel); }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  /** 数值 + 单位；null/undefined 统一渲染为「—」。 */
  function fmt(value, unit) {
    if (value === null || value === undefined) { return "—"; }
    return unit ? String(value) + unit : String(value);
  }

  /** 天气文案：优先用数据里的 weatherText，缺了按代码查表，再不行回退。 */
  function weatherLabel(text, code) {
    if (text !== null && text !== undefined && text !== "") { return String(text); }
    if (code === null || code === undefined) { return "—"; }
    return WMO_TEXT[code] !== undefined ? WMO_TEXT[code] : "未知";
  }

  /** WMO 代码 → 图标；无代码返回 null（调用方渲染「—」）。 */
  function wmoIcon(code) {
    if (code === null || code === undefined) { return null; }
    var c = Number(code);
    if (c === 0) { return ICONS.sun; }
    if (c === 1) { return ICONS.partly; }
    if (c === 2) { return ICONS.cloud; }
    if (c === 3) { return ICONS.overcast; }
    if (c === 45 || c === 48) { return ICONS.fog; }
    if (c >= 51 && c <= 57) { return ICONS.drizzle; }
    if (c >= 61 && c <= 67) { return ICONS.rain; }
    if (c >= 71 && c <= 77) { return ICONS.snow; }
    if (c >= 80 && c <= 82) { return ICONS.shower; }
    if (c === 85 || c === 86) { return ICONS.snow; }
    if (c >= 95) { return ICONS.thunder; }
    return ICONS.cloud;
  }

  /** '2026-11-26' → '周X'；第 0/1 天返回 今天/明天；解析失败返回「—」。 */
  function dayLabel(dateStr, index) {
    if (index === 0) { return "今天"; }
    if (index === 1) { return "明天"; }
    if (!dateStr) { return "—"; }
    var parts = String(dateStr).split("-");
    if (parts.length !== 3) { return "—"; }
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) { return "—"; }
    return "周" + WEEK[d.getDay()];
  }

  function emptyNote(text) {
    return '<div class="empty-note">' + esc(text) + "</div>";
  }

  /* ------------------------------------------------------------------
   * 状态：当前城市下标 + 当前小时指标标签页 + 事件页筛选分类（各自独立）
   * ------------------------------------------------------------------ */
  var state = { cityIndex: 0, hourlyTab: "overview", eventsFilter: "all" };

  function currentCity() { return DATA[state.cityIndex]; }

  /* ------------------------------------------------------------------
   * 主题切换（深色 ↔ 浅色，手动切换，偏好本地保存）。
   * 点击仅翻转 html[data-theme]，背景/文字/描边的 0.8s 渐变全部由
   * style.css 顶部的全局 transition 原生渲染——不做任何遮罩/DOM 动画，
   * 无计时器与 busy 守卫，连点也只是连续翻转 attribute，天然安全。
   * ------------------------------------------------------------------ */
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* 隐私模式可能禁用 */ }
    if (saved !== "dark" && saved !== "light") { saved = "dark"; }
    applyTheme(saved);

    var btn = document.getElementById("themeToggle");
    if (!btn) { return; }

    btn.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      applyTheme(next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    var btn = document.getElementById("themeToggle");
    if (btn) {
      btn.setAttribute("aria-label", theme === "light" ? "切换到深色主题" : "切换到浅色主题");
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* 忽略 */ }
  }

  /* ------------------------------------------------------------------
   * Footer 数据时效（A4）：N 座城市 · 数据更新于 YYYY-MM-DD HH:MM:SS；
   * 距生成 >6h 追加黄色「数据较旧，建议更新」，>24h 追加红色
   * 「数据已过期，请重新运行 fetch_weather.py」。缺失值显示「—」。
   * ------------------------------------------------------------------ */
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /** ISO 时间 → 本地 'YYYY-MM-DD HH:MM:SS'；解析失败返回 null。 */
  function formatLocal(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return null; }
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }

  function renderFooterMeta() {
    var el = document.getElementById("footerMeta");
    var srcEl = document.getElementById("footerSource");
    // 基准快照时间只读 data.js 原始值，前端永不篡改
    var raw = window.WEATHER_META || {};
    var snap = (raw.generated_at_local !== null && raw.generated_at_local !== undefined &&
        raw.generated_at_local !== "")
      ? String(raw.generated_at_local)
      : (raw.generated_at ? formatLocal(raw.generated_at) : null);
    var snapHHMM = (snap && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(snap)) ? snap.slice(11, 16) : "";

    if (srcEl) {
      srcEl.textContent = "Data: Open-Meteo · 基准数据" + (snapHHMM ? " " + snapHHMM : "");
    }

    if (!el) { return; }
    var meta = META || {};

    var count = (meta.city_count !== null && meta.city_count !== undefined)
      ? meta.city_count
      : (Array.isArray(DATA) ? DATA.length : 0);
    var live = lastLiveUpdateTime
      ? pad2(lastLiveUpdateTime.getHours()) + ":" + pad2(lastLiveUpdateTime.getMinutes())
      : snapHHMM;

    el.textContent = "";
    var line = document.createElement("span");
    line.textContent = count + " 座城市 · 实时更新于 " + (live || "—");
    el.appendChild(line);

    var ts = raw.generated_at ? new Date(raw.generated_at).getTime() : NaN;
    if (!isNaN(ts)) {
      var ageMs = Date.now() - ts;
      var cls = null;
      var msg = "";
      if (ageMs > 24 * 3600 * 1000) { cls = "danger"; msg = "数据已过期，请重新运行 fetch_weather.py"; }
      else if (ageMs > 6 * 3600 * 1000) { cls = "warn"; msg = "数据较旧，建议更新"; }
      if (cls) {
        var warn = document.createElement("span");
        warn.className = "stale " + cls;
        warn.textContent = " · " + msg;
        el.appendChild(warn);
      }
    }
  }

  /* ------------------------------------------------------------------
   * Hero
   * ------------------------------------------------------------------ */
  function renderHero(city) {
    var c = city.current || {};
    var d = city.daily || {};

    // 城市名 + 「当前」小标签（标签为静态文本，城市名统一 esc 防注入）
    $("#heroCity").innerHTML = esc(city.name || "—") + ' <span class="current-tag">当前</span>';
    $("#heroTemp").textContent = c.temp !== null && c.temp !== undefined ? c.temp : "—";
    $("#heroDeg").style.visibility = (c.temp === null || c.temp === undefined) ? "hidden" : "visible";
    $("#heroWeather").textContent = weatherLabel(c.weatherText, c.weatherCode);

    var hi = d.tempMax ? d.tempMax[0] : null;
    var lo = d.tempMin ? d.tempMin[0] : null;
    $("#heroHiLo").textContent = "最高 " + fmt(hi, "°") + " · 最低 " + fmt(lo, "°");

    $("#heroFeels").textContent = fmt(c.feelsLike, "°");
    $("#heroSunrise").textContent = fmt(d.sunrise ? d.sunrise[0] : null);
    $("#heroSunset").textContent = fmt(d.sunset ? d.sunset[0] : null);

    // hero-main 右上角的大图标：复用 wmoIcon 的 WMO→ICONS 映射注入 SVG。
    // SVG 只带 viewBox 与 fill/stroke，绝不携带内联 width 样式；尺寸由
    // CSS #heroBigIcon 强制锁死（桌面 140px / 窄屏 80px），svg 100% 填满
    // 居中。代码缺失时回退云朵，绝不渲染空内容。注入后按 hero-main 实测
    // 宽度收一档温度字号，保证固定大图标与温度大字横向永不重叠。
    var big = document.getElementById("heroBigIcon");
    if (big) { big.innerHTML = wmoIcon(c.weatherCode) || ICONS.cloud; }
    fitHeroTemp();

    updateArc(city);   // 城市切换后按当前时刻重算弧形时间轴
  }

  /** 温度字号自适应：大图标尺寸已由 CSS 锁死（桌面 140 / 窄屏 80，
   *  absolute 悬浮 hero-main 右上角 right:0 top:0），这里只调温度大字
   *  字号——用 hero-main 实测内容宽度减去图标占位（图标宽 + 12px 呼吸
   *  间距），再除以最宽温度（如 -20.5°）的墨水系数 2.4，得到任何城市
   *  都放得下的统一字号（同一视口下一致，不随城市切换忽大忽小）。
   *  实况页隐藏时宽度为 0 直接跳过，切回该页 / resize 时重算。 */
  function fitHeroTemp() {
    var main = document.querySelector(".hero-main");
    var tempEl = document.querySelector(".hero-temp");
    if (!main || !tempEl) { return; }
    var mr = main.getBoundingClientRect();
    if (mr.width < 10) { return; }
    var mobile = window.matchMedia("(max-width: 560px)").matches;
    var iconSize = mobile ? 80 : 140;
    var avail = mr.width - iconSize - 12;        // 图标占位之外的文字净宽
    var ceiling = mobile ? 120 : 200;
    var floor = mobile ? 50 : 60;
    var size = Math.max(floor, Math.min(ceiling, avail / 2.4));
    tempEl.style.fontSize = size.toFixed(1) + "px";
  }

  /* ------------------------------------------------------------------
   * 弧形时间轴（实况页底部）：本地时刻 00:00 → 24:00 全天循环，
   * 进度 t = (时*60 + 分) / 1440——24:00 天然回到起点。
   * #arcIcon 沿 SVG 弧线 getPointAtLength 定位（只写 transform，
   * 0.5s 缓动由 CSS 提供）；白天画太阳、夜间画月亮、降水画云；
   * 进度描边 stroke-dasharray、当前时刻与距日出/日落提示同步。
   * 实况页隐藏时容器宽度为 0，直接跳过，切回该页时由 switchTab 重算。
   * ------------------------------------------------------------------ */
  function updateArc(city) {
    var wrap = document.getElementById("arcTimeline");
    var path = document.getElementById("arcPath");
    var prog = document.getElementById("arcProgress");
    var icon = document.getElementById("arcIcon");
    if (!wrap || !path || !icon) { return; }

    var rect = wrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) { return; }   // 页面隐藏时无法测量

    var cur = (city && city.current) || {};
    var code = typeof cur.weatherCode === "number" ? cur.weatherCode : null;
    var precip = isPrecipCode(code);
    var day = !precip && isDaytime(city);
    var mode = precip ? "cloud" : (day ? "sun" : "moon");
    icon.classList.toggle("is-sun", mode === "sun");
    icon.classList.toggle("is-moon", mode === "moon");
    icon.classList.toggle("is-cloud", mode === "cloud");

    var now = new Date();
    var mins = now.getHours() * 60 + now.getMinutes();
    var t = Math.max(0, Math.min(1, mins / 1440));   // 00:00→24:00 全天进度

    var L = path.getTotalLength();
    var pt = path.getPointAtLength(t * L);
    var x = pt.x / 1000 * rect.width;    // viewBox 1000×200 → 实际像素
    var y = pt.y / 200 * rect.height;
    icon.style.transform =
      "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) translate(-50%,-50%)";
    if (prog) { prog.style.strokeDasharray = (t * L).toFixed(1) + " " + L.toFixed(1); }

    var nT = document.getElementById("arcNowTime");
    if (nT) { nT.textContent = pad2(now.getHours()) + ":" + pad2(now.getMinutes()); }

    var nP = document.getElementById("arcNowPhase");
    if (nP) {
      if (mode === "cloud") {
        nP.textContent = "降水进行中";
      } else {
        var d = (city && city.daily) || {};
        var sunrise = parseHM(d.sunrise && d.sunrise[0]);
        var sunset = parseHM(d.sunset && d.sunset[0]);
        if (sunrise === null) { sunrise = 6 * 60; }   // 与天空昼夜判定同口径兜底
        if (sunset === null) { sunset = 18 * 60; }
        var rest = day
          ? sunset - mins
          : (mins >= sunset ? sunrise + 1440 - mins : sunrise - mins);
        var rh = Math.floor(rest / 60);
        var rm = rest % 60;
        nP.textContent = "距" + (day ? "日落" : "日出") + " " +
          (rh > 0 ? rh + " 小时 " : "") + rm + " 分";
      }
    }

    /* 端点芯片：24 小时制弧线，左端 00:00、右端 24:00 */
    var sL = document.getElementById("arcStartLabel");
    var sT = document.getElementById("arcStartTime");
    var eL = document.getElementById("arcEndLabel");
    var eT = document.getElementById("arcEndTime");
    if (sL) { sL.textContent = "凌晨"; }
    if (sT) { sT.textContent = "00:00"; }
    if (eL) { eL.textContent = "午夜"; }
    if (eT) { eT.textContent = "24:00"; }
  }

  /* ------------------------------------------------------------------
   * 逐小时预报：9 个指标标签页（手动切换）
   * ------------------------------------------------------------------ */

  /** 标签页定义：key 对应 hourly 数据字段组合，icon 为该指标的图标。 */
  var HOURLY_TABS = [
    { key: "overview", label: "概览" },
    { key: "precip", label: "降水" },
    { key: "wind", label: "风速" },
    { key: "humidity", label: "湿度" },
    { key: "cloud", label: "云量" },
    { key: "pressure", label: "气压" },
    { key: "uv", label: "紫外线" },
    { key: "visibility", label: "可见度" },
    { key: "feels", label: "体感温度" }
  ];

  function buildHourlyTabs() {
    var box = $("#hourlyTabs");
    box.innerHTML = HOURLY_TABS.map(function (t) {
      return '<button type="button" class="hourly-tab' + (t.key === state.hourlyTab ? " active" : "") +
        '" data-tab="' + t.key + '">' + esc(t.label) + "</button>";
    }).join("");

    Array.prototype.forEach.call(box.querySelectorAll(".hourly-tab"), function (btn) {
      btn.addEventListener("click", function () {
        if (state.hourlyTab === btn.dataset.tab) { return; }
        state.hourlyTab = btn.dataset.tab;
        Array.prototype.forEach.call(box.querySelectorAll(".hourly-tab"), function (b) {
          b.classList.toggle("active", b === btn);
        });
        renderHourly(currentCity());
      });
    });
  }

  /** 每个标签页渲染一列：图标 + 数值 + 单位（概览页额外显示 WMO 图标）。 */
  function hourlyColumn(i, timeText, metric) {
    var cls = "hourly-col" + (i === 0 ? " now" : "");
    var icon = metric.icon ? '<span class="hourly-metric">' + metric.icon + "</span>" : "";
    var valueCls = "hourly-value" + (metric.precip ? " precip" : "");
    var sub = metric.sub !== null && metric.sub !== undefined && metric.sub !== ""
      ? '<span class="hourly-unit">' + metric.sub + "</span>"
      : '<span class="hourly-unit"></span>';
    return '<div class="' + cls + '">' +
      '<span class="hourly-time">' + esc(timeText) + "</span>" +
      icon +
      '<span class="' + valueCls + '">' + metric.value + "</span>" +
      (metric.unit ? '<span class="hourly-unit">' + esc(metric.unit) + "</span>" : sub) +
      "</div>";
  }

  /** 按当前标签页返回每列的内容（value 已统一格式化，缺失为「—」）。 */
  function hourlyMetricFor(city, i) {
    var h = city.hourly || {};
    var get = function (arr) { return (arr && arr[i] !== undefined) ? arr[i] : null; };
    var code = get(h.weatherCode);
    var icon = code !== null && code !== undefined ? wmoIcon(code) : null;

    switch (state.hourlyTab) {
      case "precip":
        var amount = get(h.precipitation);
        return {
          icon: METRIC_ICONS.precip,
          value: fmt(get(h.precipProb), "%"),
          unit: amount !== null ? fmt(amount, " mm") : "",
          precip: true
        };
      case "wind":
        return { icon: METRIC_ICONS.wind, value: fmt(get(h.windSpeed)), unit: "km/h" };
      case "humidity":
        return { icon: METRIC_ICONS.humidity, value: fmt(get(h.humidity), "%") };
      case "cloud":
        return { icon: METRIC_ICONS.cloud, value: fmt(get(h.cloudCover), "%") };
      case "pressure":
        return { icon: METRIC_ICONS.pressure, value: fmt(get(h.pressure)), unit: "hPa" };
      case "uv":
        return { icon: METRIC_ICONS.uv, value: fmt(get(h.uv)) };
      case "visibility":
        return { icon: METRIC_ICONS.visibility, value: fmt(get(h.visibility)), unit: "km" };
      case "feels":
        return { icon: METRIC_ICONS.feels, value: fmt(get(h.feelsLike), "°") };
      default: // overview：WMO 图标 + 气温
        return {
          icon: icon,
          value: fmt(get(h.temp), "°"),
          unit: ""
        };
    }
  }

  function renderHourly(city) {
    var h = city.hourly || {};
    var times = h.time || [];
    var track = $("#hourlyTrack");
    if (!track) { return; }

    if (!times.length) {
      track.innerHTML = emptyNote("暂无逐小时数据");
      return;
    }

    track.innerHTML = times.map(function (t, i) {
      var timeText = i === 0 ? "现在" : (/^\d{2}:\d{2}$/.test(String(t || "")) ? t : "—");
      return hourlyColumn(i, timeText, hourlyMetricFor(city, i));
    }).join("");

    /* 每次重渲染：第 0 列带 .now（hourlyColumn 内处理），轨道瞬时归零 */
    track.scrollTo({ left: 0, behavior: "auto" });
  }

  /* ------------------------------------------------------------------
   * 7 天预报（温度区间条：按本城 7 天极值归一化）
   * ------------------------------------------------------------------ */
  function renderDaily(city) {
    var d = city.daily || {};
    var dates = d.date || [];
    var hi = d.tempMax || [];
    var lo = d.tempMin || [];
    var prec = d.precipProb || [];
    var codes = d.weatherCode || [];
    var list = $("#dailyList");

    if (!dates.length) {
      list.innerHTML = emptyNote("暂无预报数据");
      return;
    }

    var vals = [];
    for (var k = 0; k < hi.length; k++) { if (hi[k] !== null && hi[k] !== undefined) { vals.push(hi[k]); } }
    for (var m = 0; m < lo.length; m++) { if (lo[m] !== null && lo[m] !== undefined) { vals.push(lo[m]); } }
    var rangeMin = vals.length ? Math.min.apply(null, vals) : 0;
    var rangeMax = vals.length ? Math.max.apply(null, vals) : 0;
    var span = rangeMax - rangeMin;
    if (span <= 0) { span = 1; }

    var rows = dates.map(function (date, i) {
      var hVal = hi[i] !== undefined ? hi[i] : null;
      var lVal = lo[i] !== undefined ? lo[i] : null;
      var icon = codes[i] !== null && codes[i] !== undefined ? wmoIcon(codes[i]) : "—";
      var has = hVal !== null && lVal !== null;

      var bar = "";
      if (has) {
        var left = (lVal - rangeMin) / span * 100;
        var width = Math.max((hVal - lVal) / span * 100, 5);
        bar = '<div class="range-labels"><span>' + fmt(lVal, "°") + "</span><span>" + fmt(hVal, "°") +
          '</span></div><div class="range-track"><div class="range-bar" style="left:' +
          left.toFixed(1) + "%;width:" + width.toFixed(1) + '%"></div></div>';
      } else {
        bar = '<div class="range-labels"><span>—</span><span>—</span></div>' +
          '<div class="range-track"></div>';
      }

      return '<div class="daily-row' + (i === 0 ? " today" : "") + '">' +
        '<span class="daily-label">' + esc(dayLabel(date, i)) + "</span>" +
        '<span class="daily-icon">' + (icon === "—" ? "—" : icon) + "</span>" +
        '<span class="daily-prec">' + DROP + fmt(prec[i], "%") + "</span>" +
        '<div class="range-cell">' + bar + "</div>" +
        "</div>";
    });
    list.innerHTML = rows.join("");
  }

  /* ------------------------------------------------------------------
   * 指标矩阵（2 列 × 3 行，6 项）。
   * 第二参数 targetContainer 为对比列容器（#indexCompare1/2/3）时，
   * 渲染到带 -compareN 后缀的节点；不传默认渲染左侧主容器
   * （#indexCurrentCards 的无后缀节点）——四列互不干扰。
   * ------------------------------------------------------------------ */
  function renderMetrics(city, targetContainer) {
    var container = targetContainer || document.getElementById("indexCurrentCards");
    if (!container) { return; }
    var grid = container.querySelector("#metricsGrid, [id^='metricsGrid-compare']");
    if (!grid) { return; }

    var c = city.current || {};
    var items = [
      { label: "体感温度", value: c.feelsLike, unit: "°C" },
      { label: "相对湿度", value: c.humidity, unit: "%" },
      { label: "气压", value: c.pressure, unit: "hPa" },
      { label: "能见度", value: c.visibility, unit: "km" },
      { label: "露点", value: c.dewPoint, unit: "°C" },
      { label: "风速", value: c.windSpeed, unit: "km/h", note: c.windDir }
    ];

    grid.innerHTML = items.map(function (it) {
      var note = it.note ? '<span class="metric-note">' + esc(it.note) + "</span>" : "";
      return '<div class="metric">' +
        '<span class="metric-label">' + esc(it.label) + "</span>" +
        '<span class="metric-value">' + fmt(it.value) +
        '<span class="metric-unit">' + (it.value === null || it.value === undefined ? "" : it.unit) + "</span></span>" +
        note + "</div>";
    }).join("");
  }

  /* ------------------------------------------------------------------
   * 趋势折线（SVG 像素级绘制 + 描边生长动画 + 悬浮 Tooltip + 历史均值参考线）
   * ------------------------------------------------------------------ */
  function renderTrend(city, retry) {
    var wrap = $("#trendWrap");
    var h = city.hourly || {};
    var times = h.time || [];
    var temps = h.temp || [];
    var N = temps.length;

    // 初次渲染时容器可能尚未完成布局（clientWidth 为 0），误判成「无数据」：
    // 延迟 80ms 重试渲染一次，仍不足 80px 才显示空态，避免无限重试。
    if (wrap.clientWidth < 80) {
      if (!retry) {
        setTimeout(function () { renderTrend(city, 1); }, 80);
        return;
      }
      wrap.innerHTML = emptyNote("暂无趋势数据");
      return;
    }

    if (N < 2) {
      wrap.innerHTML = emptyNote("暂无趋势数据");
      return;
    }

    var points = [];
    for (var i = 0; i < N; i++) {
      if (temps[i] !== null && temps[i] !== undefined) { points.push({ i: i, v: temps[i] }); }
    }
    if (points.length < 2) {
      wrap.innerHTML = emptyNote("暂无趋势数据");
      return;
    }

    var W = wrap.clientWidth;
    var H = 260;
    var P = { l: 44, r: 16, t: 16, b: 30 };
    var plotW = W - P.l - P.r;
    var plotH = H - P.t - P.b;

    var vals = points.map(function (p) { return p.v; });
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var pad = (maxV - minV) || 1;
    minV -= pad * 0.15;
    maxV += pad * 0.15;

    function x(i) { return P.l + plotW * i / (N - 1); }
    function y(v) { return P.t + (maxV - v) / (maxV - minV) * plotH; }

    // 历史均值参考线（过去 5 年同一天的最高/最低温平均）
    var mean = null;
    var hist = city.history;
    if (hist && (hist.sameDayMax || hist.sameDayMin)) {
      var histVals = []
        .concat(hist.sameDayMax || [])
        .concat(hist.sameDayMin || [])
        .filter(function (v) { return v !== null && v !== undefined; });
      if (histVals.length) {
        mean = histVals.reduce(function (a, b) { return a + b; }, 0) / histVals.length;
      }
    }

    // 温度折线 + 渐变面积
    var linePath = points.map(function (p, idx) {
      return (idx ? "L" : "M") + x(p.i).toFixed(1) + "," + y(p.v).toFixed(1);
    }).join(" ");
    var first = points[0];
    var last = points[points.length - 1];
    var yBase = y(minV);
    var areaPath = linePath + " L" + x(last.i).toFixed(1) + "," + yBase.toFixed(1) +
      " L" + x(first.i).toFixed(1) + "," + yBase.toFixed(1) + " Z";

    // 网格与坐标标签
    var grid = [];
    var ticks = [minV, (minV + maxV) / 2, maxV];
    for (var g = 0; g < 3; g++) {
      var gy = y(ticks[g]).toFixed(1);
      grid.push('<line class="trend-grid" x1="' + P.l + '" y1="' + gy + '" x2="' + W + '" y2="' + gy + '"/>');
      grid.push('<text class="trend-axis" x="' + (P.l - 6) + '" y="' + (Number(gy) + 4) +
        '" text-anchor="end">' + Math.round(ticks[g]) + "°</text>");
    }
    var xTicks = [0, 6, 12, 18, N - 1];
    xTicks.forEach(function (ti) {
      if (ti >= N) { return; }
      var anchor = ti === 0 ? "start" : (ti === N - 1 ? "end" : "middle");
      grid.push('<text class="trend-axis" x="' + x(ti).toFixed(1) + '" y="' + (H - 8) +
        '" text-anchor="' + anchor + '">' + esc(fmt(times[ti])) + "</text>");
    });

    // 历史均值线
    var meanParts = "";
    if (mean !== null && mean >= minV && mean <= maxV) {
      var my = y(mean).toFixed(1);
      meanParts =
        '<line class="trend-mean" x1="' + P.l + '" y1="' + my + '" x2="' + (W - P.r) + '" y2="' + my + '"/>' +
        '<text class="trend-mean-label" x="' + (W - P.r) + '" y="' + (Number(my) - 6) +
        '" text-anchor="end">5 年同日均值 ' + fmt(Number(mean.toFixed(1)), "°C") + "</text>";
    }

    var svg =
      '<svg id="trendSvg" viewBox="0 0 ' + W + " " + H + '">' +
      "<defs><linearGradient id='trendAreaGrad' x1='0' y1='0' x2='0' y2='1'>" +
      "<stop offset='0%' stop-color='#4da3ff' stop-opacity='0.22'/>" +
      "<stop offset='100%' stop-color='#4da3ff' stop-opacity='0'/>" +
      "</linearGradient></defs>" +
      grid.join("") +
      meanParts +
      '<path d="' + areaPath + '" fill="url(#trendAreaGrad)"/>' +
      '<path class="trend-line" d="' + linePath + '"/>' +
      '<line class="trend-guide" id="trendGuide" x1="0" y1="0" x2="0" y2="' + plotH + '" opacity="0"/>' +
      '<circle class="trend-point" id="trendPoint" r="4.5" opacity="0"/>' +
      "</svg>";

    wrap.innerHTML = svg +
      '<div class="trend-tip" id="trendTip"></div>';

    // 描边生长动画（reduced-motion 下直接落位）
    var lineEl = wrap.querySelector(".trend-line");
    if (!REDUCED && lineEl && lineEl.getTotalLength) {
      try {
        var len = lineEl.getTotalLength();
        if (len > 0) {
          lineEl.style.strokeDasharray = len;
          lineEl.style.strokeDashoffset = len;
          lineEl.style.transition = "stroke-dashoffset 1.1s ease";
          requestAnimationFrame(function () {
            requestAnimationFrame(function () { lineEl.style.strokeDashoffset = "0"; });
          });
        }
      } catch (e) { /* 动画失败不影响数据展示 */ }
    }

    // 悬浮 Tooltip：显示「时: 温度°C」
    var svgEl = wrap.querySelector("#trendSvg");
    var tip = wrap.querySelector("#trendTip");
    var guide = wrap.querySelector("#trendGuide");
    var pointEl = wrap.querySelector("#trendPoint");

    svgEl.addEventListener("mousemove", function (e) {
      var rect = svgEl.getBoundingClientRect();
      var px = e.clientX - rect.left;
      var frac = (px - P.l) / plotW;
      var idx = Math.max(0, Math.min(N - 1, Math.round(frac * (N - 1))));
      var gx = x(idx);

      guide.setAttribute("x1", gx);
      guide.setAttribute("x2", gx);
      guide.setAttribute("opacity", "1");

      var v = temps[idx] !== undefined ? temps[idx] : null;
      if (v !== null && v !== undefined) {
        var py = y(v);
        pointEl.setAttribute("cx", gx);
        pointEl.setAttribute("cy", py);
        pointEl.setAttribute("opacity", "1");
      } else {
        pointEl.setAttribute("opacity", "0");
      }

      var left = Math.max(46, Math.min(W - 46, gx));
      var top = (v !== null && v !== undefined) ? Math.max(6, y(v) - 38) : 12;
      tip.textContent = fmt(times[idx]) + " · " + fmt(v, "°C");
      tip.style.left = left + "px";
      tip.style.top = top + "px";
      tip.classList.add("visible");
    });

    svgEl.addEventListener("mouseleave", function () {
      guide.setAttribute("opacity", "0");
      pointEl.setAttribute("opacity", "0");
      tip.classList.remove("visible");
    });
  }

  /* ------------------------------------------------------------------
   * 圆环（AQI / UV 共用绘制）
   * ------------------------------------------------------------------ */
  function renderRingInto(body, frac, color, valueText, labelText) {
    var R = 54;
    var C = 2 * Math.PI * R;
    var f = Math.max(0, Math.min(1, frac === null || frac === undefined ? 0 : frac));
    var target = C * f;

    body.innerHTML =
      '<div class="ring-wrap">' +
      '<svg class="ring" viewBox="0 0 132 132">' +
      '<circle class="ring-bg" cx="66" cy="66" r="' + R + '"/>' +
      '<circle class="ring-fg" cx="66" cy="66" r="' + R + '" stroke="' + color +
      '" stroke-dasharray="0 ' + C.toFixed(1) + '" transform="rotate(-90 66 66)"/>' +
      "</svg>" +
      '<div class="ring-center"><span class="ring-value" style="color:' + color + '">' +
      esc(valueText) + '</span><span class="ring-label">' + esc(labelText) + "</span></div>" +
      "</div>";

    var fg = body.querySelector(".ring-fg");
    if (REDUCED) {
      fg.setAttribute("stroke-dasharray", target.toFixed(1) + " " + C.toFixed(1));
    } else {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          fg.style.transition = "stroke-dasharray 0.9s ease";
          fg.setAttribute("stroke-dasharray", target.toFixed(1) + " " + C.toFixed(1));
        });
      });
    }
  }

  /** US AQI 分级（颜色 + 中文等级）。 */
  function aqiLevel(aqi) {
    if (aqi === null || aqi === undefined) { return null; }
    if (aqi <= 50) { return { label: "优", color: "#4ade80" }; }
    if (aqi <= 100) { return { label: "良", color: "#facc15" }; }
    if (aqi <= 150) { return { label: "轻度污染", color: "#fb923c" }; }
    if (aqi <= 200) { return { label: "中度污染", color: "#f87171" }; }
    if (aqi <= 300) { return { label: "重度污染", color: "#c084fc" }; }
    return { label: "严重污染", color: "#e11d48" };
  }

  function renderAqi(city, targetContainer) {
    var container = targetContainer || document.getElementById("indexCurrentCards");
    if (!container) { return; }
    var body = container.querySelector("#aqiBody, [id^='aqiBody-compare']");
    if (!body) { return; }

    var air = city.air || {};
    var aqi = air.usAqi !== undefined ? air.usAqi : null;
    var info = aqiLevel(aqi);

    var valueText = aqi === null ? "—" : String(aqi);
    var labelText = info ? info.label : "—";
    var color = info ? info.color : "rgba(128,128,128,0.5)";
    var frac = aqi === null ? 0 : aqi / 300;

    var pollutants = [
      { label: "PM2.5", v: air.pm25 },
      { label: "PM10", v: air.pm10 },
      { label: "O₃", v: air.ozone },
      { label: "NO₂", v: air.no2 },
      { label: "SO₂", v: air.so2 },
      { label: "CO", v: air.co }
    ];

    renderRingInto(body, frac, color, valueText, labelText);

    var grid = document.createElement("div");
    grid.className = "pollutants-grid";
    grid.innerHTML = pollutants.map(function (p) {
      return '<div class="pollutant"><span class="pollutant-label">' + esc(p.label) +
        '</span><span class="pollutant-value">' + fmt(p.v, " μg/m³") + "</span></div>";
    }).join("");
    body.appendChild(grid);
  }

  /** UV 分级（颜色 + 防护建议）。 */
  function uvLevel(uv) {
    if (uv === null || uv === undefined) { return null; }
    if (uv <= 2) { return { label: "低", color: "#4ade80", advice: "无需特别防护" }; }
    if (uv <= 5) { return { label: "中等", color: "#facc15", advice: "外出建议涂抹防晒霜" }; }
    if (uv <= 7) { return { label: "高", color: "#fb923c", advice: "建议减少正午时段户外活动" }; }
    if (uv <= 10) { return { label: "很高", color: "#f87171", advice: "尽量避免外出，做好防晒" }; }
    return { label: "极高", color: "#c084fc", advice: "尽量减少外出，加强防晒" };
  }

  function renderUv(city, targetContainer) {
    var container = targetContainer || document.getElementById("indexCurrentCards");
    if (!container) { return; }
    var body = container.querySelector("#uvBody, [id^='uvBody-compare']");
    if (!body) { return; }

    var uv = city.current && city.current.uv !== undefined ? city.current.uv : null;
    var info = uvLevel(uv);

    var valueText = uv === null ? "—" : String(uv);
    var labelText = info ? info.label : "—";
    var color = info ? info.color : "rgba(128,128,128,0.5)";
    var frac = uv === null ? 0 : uv / 11;

    renderRingInto(body, frac, color, valueText, labelText);

    var advice = document.createElement("div");
    advice.className = "uv-advice";
    advice.textContent = info ? info.advice : "—";
    body.appendChild(advice);
  }

  /* ------------------------------------------------------------------
   * 生活指数：规则引擎（穿衣/出行/洗车/运动/防晒/晾晒 6 条建议）。
   * 输入全部来自当前城市数据快照（实况 + 未来 6h/24h 降水 + 未来 48h
   * daily 降水 + AQI），绝不写死任何天气数值；字段缺失时文案显示「—」，
   * 全部无法计算时显示「暂无足够数据」。
   * ------------------------------------------------------------------ */
  var TIP_ICONS = {
    // 全部为 stroke="currentColor" 单色图标，颜色由 level（good/warn/bad）驱动
    shirt: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>',
    travel: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>',
    car: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>',
    run: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    sun: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/></svg>',
    dry: '<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18"/><path d="M10 4l-1.5 4a3.5 3.5 0 0 0 7 0L14 4"/></svg>'
  };

  /** 取数组前 count 项中的最大数值；无有效值返回 null（缺失值纪律）。 */
  function maxOf(arr, count) {
    if (!arr || !arr.length) { return null; }
    var max = null;
    var n = Math.min(arr.length, count || arr.length);
    for (var i = 0; i < n; i++) {
      var v = arr[i];
      if (v === null || v === undefined || isNaN(Number(v))) { continue; }
      if (max === null || Number(v) > max) { max = Number(v); }
    }
    return max;
  }

  function buildTips(city) {
    var cur = city.current || {};
    var h = city.hourly || {};
    var d = city.daily || {};
    var air = city.air || {};

    var feels = (cur.feelsLike === null || cur.feelsLike === undefined || isNaN(Number(cur.feelsLike)))
      ? null : Number(cur.feelsLike);
    var humidity = (cur.humidity === null || cur.humidity === undefined || isNaN(Number(cur.humidity)))
      ? null : Number(cur.humidity);
    var wind = (cur.windSpeed === null || cur.windSpeed === undefined || isNaN(Number(cur.windSpeed)))
      ? null : Number(cur.windSpeed);
    var vis = (cur.visibility === null || cur.visibility === undefined || isNaN(Number(cur.visibility)))
      ? null : Number(cur.visibility);
    var uv = (cur.uv === null || cur.uv === undefined || isNaN(Number(cur.uv)))
      ? null : Number(cur.uv);
    var aqi = (air.usAqi === null || air.usAqi === undefined || isNaN(Number(air.usAqi)))
      ? null : Number(air.usAqi);

    // 未来 6h / 24h（hourly）与未来 48h（daily 前 2 天）的最大降水概率
    var rain6 = maxOf(h.precipProb, 6);
    var rain24 = maxOf(h.precipProb, 24);
    var rain48 = maxOf(d.precipProb, 2);

    var items = [];

    // 穿衣：按体感温度分档
    var cloth = null;
    if (feels !== null) {
      if (feels < 0) { cloth = ["羽绒服/厚棉服", "bad"]; }
      else if (feels <= 8) { cloth = ["大衣/毛衣", "warn"]; }
      else if (feels <= 15) { cloth = ["夹克/风衣", "good"]; }
      else if (feels <= 22) { cloth = ["长袖/薄外套", "good"]; }
      else { cloth = ["短袖+防晒", "warn"]; }
    }
    items.push({ icon: "shirt", title: "穿衣", text: cloth ? cloth[0] : null, level: cloth ? cloth[1] : null });

    // 出行：按优先级依次判定，全部未命中且至少一项有效才算「适宜」
    var travel = null;
    if (vis !== null && vis < 1) { travel = ["雾天，减少驾车", "bad"]; }
    else if (aqi !== null && aqi > 150) { travel = ["空气质量差，戴口罩", "bad"]; }
    else if (rain6 !== null && rain6 > 60) { travel = ["带雨具", "warn"]; }
    else if (uv !== null && uv > 7) { travel = ["注意防晒", "warn"]; }
    else if (vis !== null || aqi !== null || rain6 !== null || uv !== null) { travel = ["适宜出行", "good"]; }
    items.push({ icon: "travel", title: "出行", text: travel ? travel[0] : null, level: travel ? travel[1] : null });

    // 洗车：未来 48h 降水概率 >30% 不洗；AQI 高易沾尘
    var wash = null;
    if (rain48 !== null && rain48 > 30) { wash = ["近期有雨不洗车", "bad"]; }
    else if (aqi !== null && aqi > 150) { wash = ["易沾尘", "warn"]; }
    else if (rain48 !== null || aqi !== null) { wash = ["适宜洗车", "good"]; }
    items.push({ icon: "car", title: "洗车", text: wash ? wash[0] : null, level: wash ? wash[1] : null });

    // 运动：AQI 差转室内；体感极端时注意防护
    var sport = null;
    if (aqi !== null && aqi > 150) { sport = ["室内运动", "bad"]; }
    else if (feels !== null && (feels > 35 || feels < 0)) { sport = ["注意防护", "warn"]; }
    else if (aqi !== null || feels !== null) { sport = ["适宜户外运动", "good"]; }
    items.push({ icon: "run", title: "运动", text: sport ? sport[0] : null, level: sport ? sport[1] : null });

    // 防晒：按紫外线指数分档
    var sun = null;
    if (uv !== null) {
      if (uv <= 2) { sun = ["无需防护", "good"]; }
      else if (uv <= 5) { sun = ["涂防晒霜", "warn"]; }
      else if (uv <= 7) { sun = ["遮阳帽", "warn"]; }
      else { sun = ["避免正午外出", "bad"]; }
    }
    items.push({ icon: "sun", title: "防晒", text: sun ? sun[0] : null, level: sun ? sun[1] : null });

    // 晾晒：湿度过大或未来 24h 降水概率高不宜；风大需固定
    var dry = null;
    if ((humidity !== null && humidity > 85) || (rain24 !== null && rain24 > 40)) {
      dry = ["不适宜晾晒", "bad"];
    } else if (wind !== null && wind > 20) { dry = ["风大固定衣物", "warn"]; }
    else if (humidity !== null || rain24 !== null || wind !== null) { dry = ["适宜晾晒", "good"]; }
    items.push({ icon: "dry", title: "晾晒", text: dry ? dry[0] : null, level: dry ? dry[1] : null });

    return items;
  }

  var TIP_COLORS = { good: "#4ade80", warn: "#fbbf24", bad: "#f87171", none: "rgba(128,128,128,0.55)" };

  function renderTips(city, targetContainer) {
    var container = targetContainer || document.getElementById("indexCurrentCards");
    if (!container) { return; }
    var grid = container.querySelector("#tipsGrid, [id^='tipsGrid-compare']");
    if (!grid) { return; }

    var items = buildTips(city);

    var computable = items.filter(function (it) { return it.text !== null; });
    if (!computable.length) {
      grid.innerHTML = emptyNote("暂无足够数据");
      return;
    }

    // 网格布局由全局 .pollen-grid 提供，条目复用全局 .metric / .metric-label /
    // .pollen-value 样式；唯一内联样式是随 level 变化的图标颜色（数据驱动）
    grid.innerHTML = items.map(function (it) {
      var color = it.text === null ? TIP_COLORS.none : TIP_COLORS[it.level];
      return '<div class="metric tips-item">' +
        '<span class="metric-label tips-title"><span class="tips-icon" style="color:' + color + '">' +
        TIP_ICONS[it.icon] + "</span> " + esc(it.title) + "</span>" +
        '<span class="pollen-value tips-text">' + (it.text === null ? "—" : esc(it.text)) + "</span>" +
        "</div>";
    }).join("");
  }

  /* ------------------------------------------------------------------
   * 城市对比（订阅制）：列表 = 当前主城市（永远首位、不可移除）
   * + 已订阅城市（游客上限 2 个，localStorage 持久化，key = "subscribedCities"）。
   * 订阅列表永不包含当前主城市；点击订阅卡片 = 该城升为当前主城市，
   * 旧当前城市追加进订阅列表（先进先出，超限移除最早加入项）。
   * 卡密解锁后不限订阅数量（见下方 window.setSubscribeUnlocked 接入点）。
   * ------------------------------------------------------------------ */
  var SUBSCRIBE_KEY = "subscribedCities";
  var UNLOCK_KEY = "vipUnlocked";   // 本地解锁标记（"1" = 已解锁）
  var SUBSCRIBE_MAX = 2;         // 游客模式上限；解锁后不限制
  var subscribedCities = null;   // 延迟到数据就绪后读取缓存
  var subHintTimer = null;

  /* 解锁状态来自 localStorage（try-catch 容错：隐私模式按未解锁处理）。
     ⚠️ 本地标记可被任何人在控制台篡改，仅用于课程演示的轻量限制；
     生产环境必须把卡密校验放到 Bmob 云函数（服务端）执行，客户端只收结果。 */
  var subscribeUnlocked = false;
  try { subscribeUnlocked = window.localStorage.getItem(UNLOCK_KEY) === "1"; } catch (e) {
    subscribeUnlocked = false;
  }

  function subscribeLimit() {
    return subscribeUnlocked ? Infinity : SUBSCRIBE_MAX;
  }

  /** 解锁状态接入：on=true 解除数量限制并落盘；on=false 回到游客上限
   *  （超出部分按先进先出保留最早加入的）。 */
  window.setSubscribeUnlocked = function (on) {
    subscribeUnlocked = !!on;
    try { window.localStorage.setItem(UNLOCK_KEY, on ? "1" : "0"); } catch (e) {
      /* 隐私模式写盘失败，仅本次会话生效 */
    }
    var subs = getSubscribedCities();
    while (subs.length > subscribeLimit()) { subs.shift(); }
    saveSubscribedCities(subs);
    renderCompare(currentCity());
  };

  /** 读订阅名单：过滤 DATA 中不存在的城市、去重；游客模式只保留
   *  最早加入的前 2 个（解锁后不限）。localStorage 不可用（隐私模式）
   *  或内容损坏时返回空数组，不影响页面。 */
  function loadSubscribedCities() {
    try {
      var raw = window.localStorage.getItem(SUBSCRIBE_KEY);
      if (!raw) { return []; }
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) { return []; }
      var out = [];
      var limit = subscribeLimit();
      for (var i = 0; i < arr.length && out.length < limit; i++) {
        var nm = arr[i];
        if (typeof nm === "string" && cityIndexByName(nm) >= 0 && out.indexOf(nm) < 0) {
          out.push(nm);
        }
      }
      /* 锁定态（未解锁 / 解锁标记被清）时把超限部分同步回存盘，
         避免刷新后 localStorage 仍残留 3+ 订阅导致下次解锁又冒出来 */
      if (out.length !== arr.length) {
        try { window.localStorage.setItem(SUBSCRIBE_KEY, JSON.stringify(out)); } catch (e2) { /* 忽略 */ }
      }
      return out;
    } catch (e) {
      return [];
    }
  }

  /** 写订阅名单：游客模式裁到上限；隐私模式抛错时忽略 —— 内存数组仍在本会话生效。 */
  function saveSubscribedCities(list) {
    try {
      window.localStorage.setItem(SUBSCRIBE_KEY, JSON.stringify(list.slice(0, subscribeLimit())));
    } catch (e) { /* 仅本次会话保留，不阻断页面 */ }
  }

  function getSubscribedCities() {
    if (subscribedCities === null) { subscribedCities = loadSubscribedCities(); }
    return subscribedCities;
  }

  function cityIndexByName(name) {
    if (!name) { return -1; }
    for (var i = 0; i < DATA.length; i++) {
      if (DATA[i] && DATA[i].name === name) { return i; }
    }
    return -1;
  }

  function showSubscribeHint(msg) {
    var hint = document.getElementById("compareSubHint");
    if (!hint) { return; }
    hint.textContent = msg || "";
    clearTimeout(subHintTimer);
    if (msg) {
      subHintTimer = setTimeout(function () { hint.textContent = ""; }, 2200);
    }
  }

  /** 对比模块渲染：当前主城市在首位，订阅城市依次在后；只计算这几行的
   *  温度区间做进度条比例（样式与行结构保持原实现）。
   *  渲染前剔除与当前城市同名的订阅项，保证订阅列表永远不含当前城市
   *  （定位按钮切换时只过滤这一项，其余订阅全部保留、不额外删除）。 */
  function renderCompare(city) {
    var list = document.getElementById("compareList");
    if (!list) { return; }

    var subs = getSubscribedCities();
    var curName = (city && city.name) ? city.name : (currentCity() ? currentCity().name : "");
    var pruned = subs.filter(function (nm) { return nm !== curName; });
    if (pruned.length !== subs.length) {
      subscribedCities = pruned;
      saveSubscribedCities(pruned);
    }
    subs = pruned;

    // 定位城市取不到（无效数据）时不出现在列表；订阅城市跳过与定位城市重名的项
    var names = curName ? [curName] : [];
    subs.forEach(function (nm) {
      if (cityIndexByName(nm) >= 0 && names.indexOf(nm) < 0) { names.push(nm); }
    });

    list.innerHTML = ""; // 清空旧内容

    // 组装有效行（缺最高/最低温的跳过，与旧过滤逻辑一致）
    var rows = [];
    names.forEach(function (nm) {
      var idx = cityIndexByName(nm);
      if (idx < 0) { return; }
      var d = (DATA[idx] && DATA[idx].daily) || {};
      var lo = (d.tempMin && d.tempMin[0] !== undefined && d.tempMin[0] !== null) ? d.tempMin[0] : null;
      var hi = (d.tempMax && d.tempMax[0] !== undefined && d.tempMax[0] !== null) ? d.tempMax[0] : null;
      if (lo === null || hi === null) { return; }
      rows.push({ index: idx, name: nm, lo: lo, hi: hi, isCurrent: nm === curName });
    });

    if (!rows.length) {
      list.innerHTML = '<div style="text-align:center; padding:40px; color:#fff;">暂无对比城市，请先订阅城市</div>';
      renderCompareSubscribeUI();
      return;
    }

    // 区间归一化只基于当前展示的这些城市
    var gMin = Math.min.apply(null, rows.map(function (r) { return r.lo; }));
    var gMax = Math.max.apply(null, rows.map(function (r) { return r.hi; }));
    var span = (gMax - gMin) || 1;

    rows.forEach(function (r) {
      var left = (r.lo - gMin) / span * 100;
      var width = Math.max((r.hi - r.lo) / span * 100, 4);

      // 创建最外层的 row
      var row = document.createElement("div");
      row.className = "compare-row" + (r.isCurrent ? " current" : "");
      row.setAttribute("data-index", r.index);
      row.style.cssText = "display:flex !important; flex-direction:row !important; align-items:center !important; width:100% !important; min-height:70px !important; padding:10px 24px !important; margin-bottom:10px !important; background:rgba(255,255,255,0.06) !important; border-radius:12px !important; cursor:pointer !important; box-sizing:border-box !important; opacity:1 !important; visibility:visible !important;";

      // 创建左侧城市名（当前主城市名后追加「当前」小标记，订阅城市不渲染）
      var nameSpan = document.createElement("span");
      nameSpan.className = "compare-name";
      nameSpan.textContent = r.name;
      nameSpan.style.cssText = "width:118px !important; flex-shrink:0 !important; color:var(--text-strong) !important; font-size:20px !important; font-weight:700 !important; text-align:left !important; opacity:1 !important;";
      if (r.isCurrent) {
        var curTag = document.createElement("span");
        curTag.className = "compare-current-tag";
        curTag.textContent = "当前";
        nameSpan.appendChild(curTag);
      }

      // 创建右侧区域
      var rightDiv = document.createElement("div");
      rightDiv.style.cssText = "flex:1 !important; display:flex !important; flex-direction:column !important; justify-content:center !important;";

      // 创建温度文本
      var labelDiv = document.createElement("div");
      labelDiv.style.cssText = "display:flex !important; justify-content:space-between !important; width:100% !important; font-size:15px !important; font-weight:600 !important; color:var(--text-dim) !important; margin-bottom:6px !important;";
      labelDiv.innerHTML = "<span>" + r.lo + "°</span><span>" + r.hi + "°</span>";

      // 创建进度条轨道
      var trackDiv = document.createElement("div");
      trackDiv.style.cssText = "width:100% !important; height:10px !important; background:rgba(128,128,128,0.25) !important; border-radius:5px !important; position:relative !important;";

      // 创建进度条填充
      var barDiv = document.createElement("div");
      barDiv.style.cssText = "position:absolute !important; left:" + left.toFixed(1) + "% !important; width:" + width.toFixed(1) + "% !important; height:100% !important; background:linear-gradient(90deg, #3b82f6, #60a5fa) !important; border-radius:5px !important;";

      // 组装节点
      trackDiv.appendChild(barDiv);
      rightDiv.appendChild(labelDiv);
      rightDiv.appendChild(trackDiv);
      row.appendChild(nameSpan);
      row.appendChild(rightDiv);

      // 已订阅卡片右上角「移除」按钮（定位城市不渲染，不可移除）
      if (!r.isCurrent) {
        var removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "compare-remove";
        removeBtn.setAttribute("data-city", r.name);
        removeBtn.setAttribute("aria-label", "移除 " + r.name);
        removeBtn.textContent = "\u00d7";
        row.appendChild(removeBtn);
      }

      // 插入到列表中
      list.appendChild(row);
    });

    renderCompareSubscribeUI();
  }

  /** 订阅入口 UI：入口始终可点（满额时点击给解锁提示，而不是置灰）；
   *  选城走与搜索城市一致的 A-Z 面板（openCityPicker）。 */
  function renderCompareSubscribeUI() {
    var btn = document.getElementById("compareSubscribeBtn");
    if (!btn) { return; }
    btn.textContent = "选择城市…";
    btn.title = subscribeUnlocked
      ? "选择要订阅的对比城市（已解锁，不限数量）"
      : "订阅对比城市（游客上限 " + SUBSCRIBE_MAX + " 个）";
    /* 批量入口仅解锁后出现（游客连上限提示弹窗都只在第 3 个时触发） */
    var bSub = document.getElementById("batchSubscribeBtn");
    var bDel = document.getElementById("batchRemoveBtn");
    if (bSub) { bSub.hidden = !subscribeUnlocked; }
    if (bDel) { bDel.hidden = !subscribeUnlocked; }
  }

  /** 添加订阅：当前城市 / 重复 / 游客满额 一律拦截并提示；
   *  通过后按加入顺序追加 → 落盘 → 局部重绘（不整页刷新）。 */
  function addSubscribedCity(name) {
    var subs = getSubscribedCities();
    var curName = currentCity() ? currentCity().name : "";
    if (!name) { showSubscribeHint("请先选择要订阅的城市"); return; }
    if (cityIndexByName(name) < 0) { showSubscribeHint("该城市暂无数据"); return; }
    if (name === curName) { showSubscribeHint("不能订阅当前城市"); return; }
    if (subs.indexOf(name) >= 0) { showSubscribeHint("该城市已订阅"); return; }
    if (!subscribeUnlocked && subs.length >= SUBSCRIBE_MAX) {
      openUnlockModal("limit");
      return;
    }
    subs.push(name);
    saveSubscribedCities(subs);
    renderCompare(currentCity());
    showSubscribeHint("已订阅「" + name + "」");
  }

  /** 点击订阅卡片：该城升级为当前主城市，旧当前城市追加进订阅列表；
   *  超限按先进先出移除最早加入的订阅（游客 2 个，解锁后不限）。
   *  停留在对比页，只做局部数据切换。 */
  function promoteSubscribedCity(name) {
    var idx = cityIndexByName(name);
    var curName = currentCity() ? currentCity().name : "";
    var subs = getSubscribedCities();
    var pos = subs.indexOf(name);
    if (idx < 0 || !curName || name === curName || pos < 0) { return; }
    subs.splice(pos, 1);                                   // 被点城市离开订阅列表，升为当前
    if (subs.indexOf(curName) < 0) { subs.push(curName); } // 旧当前城市入列（最新加入）
    while (subs.length > subscribeLimit()) { subs.shift(); } // 先进先出淘汰最早加入项
    saveSubscribedCities(subs);
    renderAll(idx, true);
    syncSelect(idx);
  }

  /** 移除订阅：释放名额 → 落盘 → 局部重绘（定位城市不可移除） */
  function removeSubscribedCity(name) {
    var subs = getSubscribedCities();
    var pos = subs.indexOf(name);
    if (pos < 0) { return; }
    subs.splice(pos, 1);
    saveSubscribedCities(subs);
    renderCompare(currentCity());
    showSubscribeHint("已移除「" + name + "」");
  }

  /* ==================================================================
   * VIP 卡密解锁（三态弹窗：limit 上限提示 / key 卡密输入）
   * 校验走 Bmob auth_key 表 where key=输入值 精确匹配，命中即解锁。
   * ⚠️ 解锁标记只存 localStorage，可被控制台篡改；生产环境应把这段
   *    查询迁到 Bmob 云函数，用 Master Key 在服务端校验并把结果签回。
   * ================================================================== */

  /** 查询卡密是否有效：命中 1 条即 true；网络/服务异常抛出由调用方提示。 */
  function verifyVipKey(key) {
    var where = encodeURIComponent(JSON.stringify({ key: key }));
    var url = BMOB_AUTH_URL + "?where=" + where + "&limit=1";
    return fetch(url, { method: "GET", headers: BMOB_HEADERS }).then(function (res) {
      if (!res.ok) { throw new Error("HTTP " + res.status); }
      return res.json();
    }).then(function (data) {
      return !!(data && Array.isArray(data.results) && data.results.length > 0);
    });
  }

  var unlockModalEl = null;
  var unlockBusy = false;

  /** 打开解锁弹窗：state = "limit"（上限提示）| "key"（卡密输入）。 */
  function openUnlockModal(state) {
    unlockModalEl = unlockModalEl || document.getElementById("unlockModal");
    if (!unlockModalEl) { return; }
    showUnlockState(state || "limit");
    var err = document.getElementById("unlockError");
    if (err) { err.textContent = ""; }
    unlockModalEl.classList.add("show");
    unlockModalEl.setAttribute("aria-hidden", "false");
  }

  function showUnlockState(name) {
    if (!unlockModalEl) { return; }
    var states = unlockModalEl.querySelectorAll("[data-unlock-state]");
    for (var i = 0; i < states.length; i++) {
      states[i].hidden = states[i].getAttribute("data-unlock-state") !== name;
    }
    if (name === "key") {
      var input = document.getElementById("unlockKeyInput");
      var err = document.getElementById("unlockError");
      if (err) { err.textContent = ""; }
      if (input) {
        input.value = "";
        input.type = "password";
        setUnlockEye(false);
        /* 不自动聚焦：让灰色 placeholder「联系张长有获取VIP卡密」先露出，
           用户点击输入框后由 focus 监听清空 placeholder 再输入 */
      }
    }
  }

  function closeUnlockModal() {
    if (!unlockModalEl) { return; }
    unlockModalEl.classList.remove("show");
    unlockModalEl.setAttribute("aria-hidden", "true");
    unlockBusy = false;
    var btn = document.getElementById("unlockVerify");
    if (btn) { btn.disabled = false; btn.textContent = "验证"; }
  }

  /** 眼睛图标：show=true 显示明文。
   *  容器恒定、两个 i 图标只切 display（不增删 DOM）：
   *  text → 显示 👁；password → 显示 🙈。 */
  function setUnlockEye(show) {
    var input = document.getElementById("unlockKeyInput");
    var eye = document.getElementById("unlockEye");
    if (!input || !eye) { return; }
    input.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", show ? "true" : "false");
    eye.setAttribute("aria-label", show ? "隐藏卡密" : "显示卡密");
    var open = eye.querySelector(".eye-open");
    var close = eye.querySelector(".eye-close");
    if (open) { open.style.display = show ? "" : "none"; }
    if (close) { close.style.display = show ? "none" : ""; }
  }

  /** 提交卡密：命中 → 解锁并关窗；未命中 → 窗内「密钥无效」；异常 → 网络提示。 */
  function submitUnlockKey() {
    if (unlockBusy) { return; }
    var input = document.getElementById("unlockKeyInput");
    var err = document.getElementById("unlockError");
    var btn = document.getElementById("unlockVerify");
    var val = input ? input.value.trim() : "";
    if (!val) { if (err) { err.textContent = "请输入卡密"; } return; }
    unlockBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = "验证中…"; }
    if (err) { err.textContent = ""; }
    verifyVipKey(val).then(function (ok) {
      unlockBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = "验证"; }
      if (ok) {
        window.setSubscribeUnlocked(true);
        closeUnlockModal();
        showToast("解锁成功，订阅数量不再受限");
      } else if (err) {
        err.textContent = "密钥无效";
      }
    }, function () {
      unlockBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = "验证"; }
      if (err) { err.textContent = "网络异常，请稍后重试"; }
    });
  }

  function initUnlockModal() {
    unlockModalEl = document.getElementById("unlockModal");
    if (!unlockModalEl) { return; }

    unlockModalEl.addEventListener("click", function (e) {
      if (e.target.closest("[data-unlock-close]")) { closeUnlockModal(); return; }
      if (e.target.closest("#unlockRemoveEntry")) { closeUnlockModal(); return; } // 等同取消
      if (e.target.closest("#unlockOpenKey")) { showUnlockState("key"); return; }
      if (e.target.closest("#unlockBack")) { showUnlockState("limit"); return; }
      if (e.target.closest("#unlockEye")) { setUnlockEye(document.getElementById("unlockKeyInput").type === "password"); return; }
      if (e.target.closest("#unlockVerify")) { submitUnlockKey(); return; }
    });

    var input = document.getElementById("unlockKeyInput");
    if (input) {
      /* placeholder 聚焦时清空、失焦恢复（灰色提示文字仅在空闲时出现）。
         点击额外兜底：部分无焦点环境不派发 focus 事件 */
      var ph = input.getAttribute("placeholder");
      var clearPh = function () { input.setAttribute("placeholder", ""); };
      input.addEventListener("focus", clearPh);
      input.addEventListener("click", clearPh);
      input.addEventListener("blur", function () { input.setAttribute("placeholder", ph || ""); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); submitUnlockKey(); }
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && unlockModalEl.classList.contains("show")) { closeUnlockModal(); }
    });
  }

  /** 批量订阅：过滤当前城市 / 无效名 / 已订阅后追加，一次落盘一次重绘。 */
  function batchSubscribeCities(names) {
    var subs = getSubscribedCities();
    var curName = currentCity() ? currentCity().name : "";
    var added = 0;
    (names || []).forEach(function (nm) {
      if (!nm || nm === curName || cityIndexByName(nm) < 0) { return; }
      if (subs.indexOf(nm) >= 0) { return; }
      subs.push(nm);
      added++;
    });
    if (!added) { showSubscribeHint("没有可订阅的城市"); return; }
    saveSubscribedCities(subs);
    renderCompare(currentCity());
    showSubscribeHint("已批量订阅 " + added + " 个城市");
  }

  /** 批量删除：只移除订阅列表里真实存在的项（当前城市不在列表中，天然安全）。 */
  function batchRemoveCities(names) {
    var subs = getSubscribedCities();
    var pick = names || [];
    var kept = subs.filter(function (nm) { return pick.indexOf(nm) < 0; });
    var removed = subs.length - kept.length;
    if (!removed) { showSubscribeHint("没有可删除的订阅"); return; }
    subscribedCities = kept;
    saveSubscribedCities(kept);
    renderCompare(currentCity());
    showSubscribeHint("已批量移除 " + removed + " 个城市");
  }
  /* ------------------------------------------------------------------
   * 全国空间分布（#page-compare 顶部）：ECharts 中国地图 + 经纬度散点，
   * visualMap 按温度蓝→红着色。ECharts 在隐藏容器里拿不到宽高，因此
   * 一律等该页可见后再渲染（lazy init + resize 校正）。
   * ------------------------------------------------------------------ */
  var myMapChart = null;

  function initMapChart() {
    var chartDom = document.getElementById("chinaMap");
    if (!chartDom || typeof echarts === "undefined") { return; }
    myMapChart = echarts.init(chartDom);
    window.addEventListener("resize", function () { if (myMapChart) { myMapChart.resize(); } });
  }

  function renderMap() {
    if (!DATA || !DATA.length) { return; }
    var chartDom = document.getElementById("chinaMap");
    if (!chartDom || typeof echarts === "undefined") { return; }
    if (!myMapChart) { initMapChart(); }
    if (!myMapChart) { return; }
    myMapChart.resize();   // 隐藏期间宽高为 0，切到本页后校正

    // CITY_COORDS 为 [lat, lon]，散点 value 用 [lon, lat, temp]
    var points = [];
    var temps = [];
    DATA.forEach(function (c) {
      var coord = c && CITY_COORDS[c.name];
      var t = c && c.current ? c.current.temp : null;
      if (!coord || typeof t !== "number") { return; }
      points.push({ name: c.name, value: [coord[1], coord[0], t] });
      temps.push(t);
    });
    if (!points.length) { return; }

    var tMin = Math.floor(Math.min.apply(null, temps));
    var tMax = Math.ceil(Math.max.apply(null, temps));
    var isLight = document.documentElement.dataset.theme === "light";

    myMapChart.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(15, 18, 28, 0.92)",
        borderColor: "rgba(255,255,255,0.16)",
        textStyle: { color: "#eaeef7", fontSize: 13 },
        formatter: function (p) {
          var v = p.value || [];
          return v.length >= 3 ? p.name + "：" + v[2] + "℃" : p.name;
        }
      },
      visualMap: {
        min: tMin,
        max: tMax,
        left: 16,
        bottom: 16,
        text: ["高温", "低温"],
        calculable: true,
        textStyle: { color: isLight ? "#334155" : "#c9d3e4" },
        inRange: { color: ["#3b82f6", "#22d3ee", "#fbbf24", "#ef4444"] }
      },
      geo: {
        map: "china",
        roam: true,
        scaleLimit: { min: 1, max: 10 },   // 最小不可再缩小，防止地图缩成小点
        zoom: 1.15,
        label: { show: false },
        itemStyle: {
          areaColor: isLight ? "rgba(226, 232, 244, 0.9)" : "rgba(28, 36, 52, 0.9)",
          borderColor: isLight ? "rgba(90, 120, 160, 0.45)" : "rgba(140, 180, 235, 0.35)",
          borderWidth: 1
        },
        emphasis: {
          label: { show: false },
          itemStyle: { areaColor: isLight ? "#cdd9ec" : "#243049" }
        }
      },
      series: [{
        type: "scatter",
        name: "城市气温",
        coordinateSystem: "geo",
        data: points,
        symbolSize: 9,
        itemStyle: {
          borderColor: "rgba(255,255,255,0.85)",
          borderWidth: 1,
          shadowBlur: 6,
          shadowColor: "rgba(0,0,0,0.35)"
        },
        emphasis: { scale: 1.8 },
        zlevel: 1
      }]
    });
  }

  /* ------------------------------------------------------------------
   * 气象事件页：数据来自 fetch_weather.py 规则引擎生成的
   * window.WEATHER_EVENTS（WMO ≥ 71 降雪 / ≥ 61 降雨 / 风速 > 20km/h
   * 大风 / > 35℃ 或 < -15℃ 气温 / 晴朗 info 提示，每城 1-2 条）。
   * renderEvents(currentCityName) 先把当前城市的事件用稳定排序强制置顶，
   * 再按分类筛选芯片（全部/降雪/降雨/大风/气温/晴好）过滤渲染。
   * 卡片按 level 着色：danger → sev-2（红）/ warning → sev-1（琥珀）/
   * info → sev-0（蓝）。点击非当前城市的事件卡片 → 切换该城数据，
   * 事件流立刻以该城置顶（见 bindPageDelegation）。
   * ------------------------------------------------------------------ */
  var EVENT_ICONS = {
    snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 13a4.5 4.5 0 0 0-.4-9A6 6 0 0 0 5.6 6.5 3.5 3.5 0 0 0 6.5 13h11z"/><path d="M8 16.5v.01M12 18.5v.01M16 16.5v.01M10 20.5v.01M14 20.5v.01"/></svg>',
    rain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 13a4.5 4.5 0 0 0-.4-9A6 6 0 0 0 5.6 6.5 3.5 3.5 0 0 0 6.5 13h11z"/><path d="M9 16.5l-.8 2M13 16.5l-.8 2M17 16.5l-.8 2"/></svg>',
    wind: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h15a3 3 0 1 1-3 3"/><path d="M3 16h7a2.5 2.5 0 1 1-2.5 2.5"/></svg>',
    temp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4a2 2 0 0 1 4 0v9.5a4.5 4.5 0 1 1-4 0V4z"/><path d="M12 7v6"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19"/></svg>'
  };

  var LEVEL_SEV = { danger: 2, warning: 1, info: 0 };
  var LEVEL_TEXT = { danger: "危险", warning: "预警", info: "提示" };

  function renderEvents(currentCityName) {
    var list = document.getElementById("eventsList");
    if (!list) { return; }

    var cityName = currentCityName || (currentCity() ? currentCity().name : "");
    var src = window.WEATHER_EVENTS;
    var events = Array.isArray(src) ? src.slice() : [];

    // 当前城市的事件强制置顶（稳定排序，其余保持数据源顺序）
    if (events.length > 1) {
      events.sort(function (a, b) {
        return (a.city === cityName ? 0 : 1) - (b.city === cityName ? 0 : 1);
      });
    }

    var filter = state.eventsFilter || "all";
    var shown = filter === "all" ? events : events.filter(function (ev) {
      return ev.type === filter;
    });

    if (!shown.length) {
      list.innerHTML = '<div class="events-empty">该分类下暂无事件，切换其它分类看看。</div>';
    } else {
      list.innerHTML = shown.map(function (ev, i) {
        var sev = LEVEL_SEV[ev.level] !== undefined ? LEVEL_SEV[ev.level] : 0;
        var isCurrent = ev.city === cityName;
        return '<article class="card event-card sev-' + sev + '" data-city="' + esc(ev.city) +
          '" tabindex="0" style="--i:' + Math.min(i, 10) + '" aria-label="' + esc(ev.city) +
          " · " + esc(ev.title) + "（点击切换至该城市）\">" +
          '<div class="event-icon" aria-hidden="true">' + (EVENT_ICONS[ev.type] || EVENT_ICONS.sun) + "</div>" +
          '<div class="event-body">' +
          '<div class="event-top"><span class="event-badge">' + (LEVEL_TEXT[ev.level] || "提示") + "</span>" +
          '<h3 class="event-title">' + esc(ev.title) + "</h3>" +
          (isCurrent ? '<span class="event-here">当前城市</span>' : "") + "</div>" +
          '<p class="event-desc">' + esc(ev.desc) + "</p>" +
          '<div class="event-meta"><span class="event-time">' + esc(ev.city) + " · " + esc(ev.time) + "</span>" +
          '<button type="button" class="event-go" data-city="' + esc(ev.city) +
          '">查看' + esc(ev.city) + "实况 →</button></div>" +
          "</div></article>";
      }).join("");
    }

    var count = document.getElementById("eventsCount");
    if (count) {
      count.textContent = "共 " + events.length + " 条 · 显示 " + shown.length + " 条";
    }

    var counts = { all: events.length, snow: 0, rain: 0, wind: 0, temp: 0, sun: 0 };
    events.forEach(function (ev) {
      if (counts[ev.type] !== undefined) { counts[ev.type]++; }
    });
    Array.prototype.forEach.call(document.querySelectorAll(".ef-count"), function (sp) {
      sp.textContent = counts[sp.dataset.count] !== undefined ? counts[sp.dataset.count] : 0;
    });
    Array.prototype.forEach.call(document.querySelectorAll(".events-filter"), function (b) {
      var on = b.dataset.filter === filter;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  /* ------------------------------------------------------------------
   * 指数页四城同屏对比：城市查找 + 三个对比槽的渲染/复位。
   * populateCompareOptions 在数据就绪时重建 3 个下拉（排除当前城市）；
   * applyCompareSlot(slot, name)：该槽「无」→ 隐藏对应列、标题复位；
   * 有城市 → 显示列、写标题、把该城数据渲染进 -compareN 后缀节点
   * （与当前城市无后缀节点完全隔离，互不干扰）；
   * updateCompareSlot 处理 change：与当前城市或其它槽重复时自动清空
   * 该槽并通过 #compareHint 给出 2.2s 短暂提示。
   * ------------------------------------------------------------------ */
  var COMPARE_SLOTS = ["1", "2", "3"];

  function cityByName(name) {
    if (!name) { return null; }
    for (var i = 0; i < DATA.length; i++) {
      if (DATA[i].name === name) { return DATA[i]; }
    }
    return null;
  }

  function applyCompareSlot(slot, name) {
    var page = document.getElementById("page-index");
    var col = document.getElementById("indexCompare" + slot);
    if (!page || !col) { return; }

    var title = document.getElementById("titleCompare" + slot);
    var city = cityByName(name);
    if (!city) {
      col.style.display = "none";
      col.setAttribute("aria-hidden", "true");
      if (title) { title.textContent = "对比城市 " + slot; }
    } else {
      col.style.display = "";
      col.removeAttribute("aria-hidden");
      if (title) { title.textContent = city.name; }
      renderAqi(city, col);
      renderUv(city, col);
      renderMetrics(city, col);
      renderTips(city, col);
    }

    // 列容器类名（紧凑内边距 + cols-N 宽度分配）统一交给 updateIndexCols
    updateIndexCols();
  }

  /** 按同屏城市总数维护指数页列容器类名：当前城市恒占 1 列，加上已选
   *  对比槽数即总数。is-comparing / is-comparing-full 控制卡片紧凑内边距；
   *  cols-1/2/3/4 控制每列宽度（1 城居中 60%、2 城各 50%、3 城各 33%、
   *  4 城各 25%），配合 .index-col 的 width/flex 过渡实现丝滑伸缩。 */
  function updateIndexCols() {
    var page = document.getElementById("page-index");
    var cols = document.querySelector("#page-index .index-cols");
    if (!page || !cols) { return; }
    var filled = 0;
    for (var s = 0; s < COMPARE_SLOTS.length; s++) {
      if (compareTriggerValue(COMPARE_SLOTS[s])) { filled++; }
    }
    page.classList.toggle("is-comparing", filled > 0);
    page.classList.toggle("is-comparing-full", filled === COMPARE_SLOTS.length);
    var total = 1 + filled;
    for (var n = 1; n <= 4; n++) { cols.classList.toggle("cols-" + n, n === total); }
  }

  /** 对比槽提示条：重复选择时的短暂提示，2.2s 后自动隐去。 */
  var hintTimer = null;
  function showCompareHint(msg) {
    var hint = document.getElementById("compareHint");
    if (!hint) { return; }
    hint.textContent = msg;
    hint.classList.add("show");
    if (hintTimer) { clearTimeout(hintTimer); }
    hintTimer = setTimeout(function () { hint.classList.remove("show"); }, 2200);
  }

  /** 对比槽当前值：从对应触发器按钮的 data-city 读取（空串 = 无）。 */
  function compareTriggerValue(slot) {
    var btn = document.getElementById("triggerCompare" + slot);
    return btn ? (btn.dataset.city || "") : "";
  }

  /** 对比槽选择处理：重复选择（= 当前城市或已在其它槽）自动清空并提示。
   *  slot 为 "1"/"2"/"3"，name 为空串表示「无（不展示）」。 */
  function updateCompareSlot(slot, name) {
    var btn = document.getElementById("triggerCompare" + slot);

    function clearSlot() {
      if (btn) {
        btn.dataset.city = "";
        btn.textContent = "无（不展示）";
      }
      applyCompareSlot(slot, "");
    }

    if (name) {
      if (DATA[state.cityIndex] && name === DATA[state.cityIndex].name) {
        clearSlot();
        showCompareHint("当前城市已在左侧展示，无需重复对比");
        return;
      }
      for (var i = 0; i < COMPARE_SLOTS.length; i++) {
        if (COMPARE_SLOTS[i] !== slot && compareTriggerValue(COMPARE_SLOTS[i]) === name) {
          clearSlot();
          showCompareHint("该城市已在对比槽 " + COMPARE_SLOTS[i] + " 中，请换一个");
          return;
        }
      }
    }

    if (btn) {
      btn.dataset.city = name || "";
      btn.textContent = name || "无（不展示）";
    }
    applyCompareSlot(slot, name);
  }

  /** 主城市切换后调用：三个对比槽全部复位「无」并收起全部对比列。 */
  function resetCompareCity() {
    for (var s = 0; s < COMPARE_SLOTS.length; s++) {
      var btn = document.getElementById("triggerCompare" + COMPARE_SLOTS[s]);
      if (btn) {
        btn.dataset.city = "";
        btn.textContent = "无（不展示）";
      }
      applyCompareSlot(COMPARE_SLOTS[s], "");
    }
  }

  /* ------------------------------------------------------------------
   * 定位函数
   * ------------------------------------------------------------------ */
  function locateNearestCity() {
    if (!navigator.geolocation) { return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      var best = -1, bestD = Infinity;
      for (var i = 0; i < DATA.length; i++) {
        var c = CITY_COORDS[DATA[i].name];
        if (!c) { continue; }
        var dx = (c[1] - lon) * Math.cos(lat * Math.PI / 180);
        var dy = c[0] - lat;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) {
        currentLocatedCity = DATA[best].name;
        if (best !== state.cityIndex) {
          renderAll(best, true);
          syncSelect(best);
        }
        showToast("已为您定位到当前城市：" + currentLocatedCity);
      }
    }, function () {}, { timeout: 8000, maximumAge: 600000 });
  }

  /* 顶部居中的定位提示：插入后下一帧淡入，2s 后淡出并移除 */
  var locateToastEl = null;
  function showToast(text) {
    if (locateToastEl && locateToastEl.parentNode) {
      locateToastEl.parentNode.removeChild(locateToastEl);
    }
    var el = document.createElement("div");
    el.className = "locate-toast";
    el.setAttribute("role", "status");
    el.textContent = text;
    document.body.appendChild(el);
    locateToastEl = el;
    requestAnimationFrame(function () { el.classList.add("is-visible"); });
    setTimeout(function () {
      el.classList.remove("is-visible");
      setTimeout(function () {
        if (el.parentNode) { el.parentNode.removeChild(el); }
        if (locateToastEl === el) { locateToastEl = null; }
      }, 320);
    }, 2000);
  }

  /* 一键定位按钮：已定位则跳到定位城市（纯本地切换，不发网络请求） */
  function initLocate() {
    var btn = document.getElementById("locateBtn");
    if (!btn) { return; }
    btn.addEventListener("click", function () {
      var idx = currentLocatedCity ? findCityIndex(currentLocatedCity) : -1;
      if (idx < 0) {
        showToast("尚未定位成功，请先在浏览器中允许定位");
        return;
      }
      renderAll(idx, true);
      syncSelect(idx);
    });
  }

  /* ------------------------------------------------------------------
   * 意见反馈弹窗：顶栏按钮打开 → 实时字数 → 提交到 Bmob（User 表，
   * type="feedback"）；空白内容拦截，成功/失败均关闭弹窗并 showToast
   * ------------------------------------------------------------------ */
  function initFeedback() {
    var modal = document.getElementById("feedbackModal");
    var btn = document.getElementById("feedbackBtn");
    var input = document.getElementById("feedbackText");
    var countEl = document.getElementById("charCount");
    var cancelBtn = document.getElementById("feedbackCancel");
    var submitBtn = document.getElementById("feedbackSubmit");
    if (!modal || !btn || !input) { return; }

    function open() {
      modal.classList.add("show");
      input.focus();
    }
    function close() {
      modal.classList.remove("show");
      input.value = "";
      if (countEl) { countEl.textContent = "0/200"; }
    }

    btn.addEventListener("click", open);
    if (cancelBtn) { cancelBtn.addEventListener("click", close); }
    // 点击遮罩（内容区之外）也关闭
    modal.addEventListener("click", function (e) {
      if (e.target === modal) { close(); }
    });
    input.addEventListener("input", function () {
      if (countEl) { countEl.textContent = input.value.length + "/200"; }
    });

    if (submitBtn) {
      submitBtn.addEventListener("click", function () {
        var content = input.value.trim();
        if (!content) {
          showToast("请先填写反馈内容");
          return;
        }
        submitBtn.disabled = true;
        fetch("https://api.bmobcloud.com/1/classes/User", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Bmob-Application-Id": "3903c5a9635eb4f959138bc8c1aab74d",
            "X-Bmob-REST-API-Key": "fc7c77a1e3687c46f5375c4b11749992"
          },
          body: JSON.stringify({ content: content, type: "feedback" })
        }).then(function () {
          close();
          showToast("感谢您的反馈！");
        }).catch(function () {
          close();
          showToast("网络异常，反馈暂未送达");
        }).then(function () {
          submitBtn.disabled = false;
        });
      });
    }
  }
  /* ------------------------------------------------------------------
   * 全量渲染 + fadeIn 联动
   * ------------------------------------------------------------------ */
  function renderAll(index, fade) {
    // 记录当前城市：任何一次渲染（含用户手动切换）都把 userSelectedCityName
    // 更新为当前城市，供自动刷新后恢复城市使用
    if (DATA && DATA[index] && DATA[index].name) {
      userSelectedCityName = DATA[index].name;
    }

    var switched = state.cityIndex !== index;
    state.cityIndex = index;
    var city = DATA[index];
    if (!city) { return; }

    // 主城市切换：3 个对比槽与全部对比列复位为「无」；刷新同一城市则保留对比状态
    if (switched) {
      resetCompareCity();
    }

    renderHero(city);
    renderHourly(city);
    renderDaily(city);
    renderMetrics(city);
    renderTrend(city);
    renderAqi(city);
    renderUv(city);
    renderTips(city);
    renderCompare(city);
    // 指数页对比列标题：左列始终显示当前城市名（右侧三列由 applyCompareSlot 维护）
    var titleCur = document.getElementById("titleCurrent");
    if (titleCur) { titleCur.textContent = city.name; }
    // 城市切换后事件流立刻以该城置顶（renderEvents 内部按 city 名排序）
    renderEvents(city.name);

    // 动态气象背景只随城市切换更新（与标签页/滚动等卡片状态无关）；
    // 云层漂移速度同步按该城风速调整
    applySkyBackground(city);
    applyWind(city);

    // 同一城市刷新（如点击刷新按钮）时，把已选对比槽重新渲染一遍，
    // 保持与左侧数据同步
    if (!switched) {
      for (var cs = 0; cs < COMPARE_SLOTS.length; cs++) {
        var cname = compareTriggerValue(COMPARE_SLOTS[cs]);
        if (cname) { applyCompareSlot(COMPARE_SLOTS[cs], cname); }
      }
    }
    updateIndexCols();   // 首屏/刷新后也保证 cols-N 与同屏城市数一致

    if (fade && !REDUCED) {
      [document.getElementById("hero"), document.querySelector(".app-page.active")].forEach(function (el) {
        if (!el) { return; }
        el.animate(
          [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
          { duration: 450, easing: "ease" }
        );
      });
    }

    // 全国分布页可见时同步刷新地图散点（隐藏页跳过，避免零宽渲染）
    var comparePage = document.getElementById("page-compare");
    if (comparePage && comparePage.classList.contains("active")) { renderMap(); }
  }

  /* ------------------------------------------------------------------
   * 逐小时卡片横向滚动：左右箭头手动控制，无自动轮播；点击卡片
   * 平滑居中由 bindPageDelegation 里的 .hourly-col 委托处理。
   * ------------------------------------------------------------------ */
  var hourlyNav = {
    track: null,

    init: function () {
      this.track = document.getElementById("hourlyTrack");
      var self = this;

      document.getElementById("hourlyPrev").addEventListener("click", function () {
        self.scrollBy(-1);
      });
      document.getElementById("hourlyNext").addEventListener("click", function () {
        self.scrollBy(1);
      });
    },

    scrollBy: function (dir) {
      var t = this.track;
      if (!t) { return; }
      var step = Math.max(t.clientWidth * 0.8, 240);
      var target = t.scrollLeft + step * dir;
      target = Math.max(0, Math.min(t.scrollWidth - t.clientWidth, target));
      t.scrollTo({ left: target, behavior: REDUCED ? "auto" : "smooth" });
    }
  };

  /* ------------------------------------------------------------------
   * 空数据状态：不绑定事件、不启动定时器
   * ------------------------------------------------------------------ */
  function renderEmpty() {
    var app = document.getElementById("app");
    app.innerHTML =
      '<section class="hero"><div class="hero-inner"><div class="empty-state">' +
      '<p class="empty-title">暂无数据快照</p>' +
      '<p class="empty-sub">请先运行 fetch_weather.py 生成 data.js，然后重新打开本页面</p>' +
      "</div></div></section>";
    var meta = document.getElementById("footerMeta");
    meta.style.display = "none";
    // 空态：隐藏多页 Tab、禁用自定义城市下拉（CSS body.is-empty 接管）
    document.body.classList.add("is-empty");
  }

  /* ------------------------------------------------------------------
   * 看板一次性交互绑定（appBound 守卫，只执行一次）：逐小时箭头、
   * 星空、滚动渐显、窗口 resize。空态（renderEmpty）曾清空 #app 后，
   * bootstrapData 恢复骨架并把 appBound 复位，再走到这里重新绑定到
   * 新节点；正常刷新时骨架未动，不会重复绑定。
   * ------------------------------------------------------------------ */
  var APP_HTML = document.getElementById("app") ? document.getElementById("app").innerHTML : "";
  var appBound = false;

  function ensureAppBound() {
    if (appBound) { return; }
    appBound = true;

    hourlyNav.init();

    // 动态背景的星星与滚动渐显
    initStars();
    initReveal();

    // 窗口尺寸变化时重绘趋势折线 + 重算弧形时间轴坐标（弧线随宽度伸缩）；
    // 图表页/实况页隐藏时宽度为 0，各自函数内部跳过，切到该页时再算
    var resizeTimer = null;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var chart = document.getElementById("page-chart");
        if (chart && chart.classList.contains("active")) { renderTrend(currentCity()); }
        updateArc(currentCity());
        fitHeroTemp();
        // 天体弧线起点跟随 hero 面板右缘（窄桌面双栏比例变化时同步重定位）
        applySkyBackground(currentCity());
      }, 200);
    });
  }

  /* ------------------------------------------------------------------
   * 城市选择面板（12306 风格）：触发器显示当前城市；
   * 点击后弹出大面板，城市按拼音首字母 A-Z 分组，右侧字母导航快速跳转；
   * 点击/键盘监听只绑定一次（事件委托在容器上），支持点击外部关闭、
   * Enter/空格开合、方向键移动焦点、Esc 关闭。
   * ------------------------------------------------------------------ */
  var CITY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#".split("");

  /** 按首字母分组生成城市列表 HTML（顶栏面板与通用选择器共用）。
   *  opts.noneLabel → 顶部追加「无（不展示）」按钮（data-name=""）；
   *  opts.excludeName → 排除指定城市（默认当前主城市；传空串 = 全量展示）；
   *  opts.candidateNames → 只保留数组内的城市（批量订阅候选名单）；
   *  opts.markedNames / opts.markedLabel → 数组中城市加视觉标记并追加说明
   *  （仍然可点击，点击后由回调按业务规则提示，如「已订阅」）。 */
  function buildCityGroupsHtml(opts) {
    opts = opts || {};
    var marked = opts.markedNames || [];
    var markedLabel = opts.markedLabel || "";
    var candidates = opts.candidateNames || null;
    var groups = {};
    DATA.forEach(function (c, i) {
      if (!c || !c.name || c.name === opts.excludeName) { return; }
      if (candidates && candidates.indexOf(c.name) < 0) { return; }
      var k = CITY_INITIALS[c.name] || "#";
      (groups[k] || (groups[k] = [])).push(i);
    });

    var html = "";
    if (opts.noneLabel) {
      html += '<button type="button" class="city-btn city-btn-none" data-name="">' +
        esc(opts.noneLabel) + "</button>";
    }
    html += CITY_ALPHABET.reduce(function (acc, L) {
      var idxs = groups[L];
      if (!idxs) { return acc; }
      acc += '<div class="letter-group" data-letter="' + L + '">' + L + "</div>";
      return acc + idxs.map(function (i) {
        var mk = marked.indexOf(DATA[i].name) >= 0;
        return '<button type="button" class="city-btn' + (mk ? " is-marked" : "") +
          '" data-index="' + i + '" data-name="' + esc(DATA[i].name) +
          '" role="option" aria-selected="false">' +
          esc(DATA[i].name) + (mk ? esc(markedLabel) : "") + "</button>";
      }).join("");
    }, "");

    return {
      html: html,
      letters: CITY_ALPHABET.filter(function (L) { return !!groups[L]; })
    };
  }

  /** 右侧字母导航条 HTML：A-Z + #，无城市的字母置灰不可点。 */
  function buildLetterNavHtml(letters) {
    return CITY_ALPHABET.map(function (L) {
      var empty = letters.indexOf(L) < 0;
      return '<button type="button" class="letter-btn' + (empty ? " is-empty" : "") +
        '" data-letter="' + L + '"' + (empty ? ' tabindex="-1" aria-disabled="true"' : "") +
        ">" + L + "</button>";
    }).join("");
  }

  /** 绑定字母导航：点击平滑跳转分组 + 列表滚动实时高亮当前分组。
   *  绑定在容器上只执行一次，列表内容可反复重建。 */
  function bindLetterNav(bodyEl, navEl) {
    function highlight(letter) {
      Array.prototype.forEach.call(navEl.querySelectorAll(".letter-btn"), function (b) {
        b.classList.toggle("active", b.dataset.letter === letter);
      });
    }
    navEl.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".letter-btn") : null;
      if (!b) { return; }
      // 阻止冒泡到 document 的外部点击关闭逻辑（顶栏面板 / 模态都依赖它）
      e.stopPropagation();
      if (b.classList.contains("is-empty")) { return; }
      var group = bodyEl.querySelector('.letter-group[data-letter="' + b.dataset.letter + '"]');
      if (group) {
        // Chromium 下 sticky 分组的 offsetTop 返回吸顶后的视觉位置（滚到底时
        // 所有滚出视口的组都报同一值），改用其后第一个非 sticky 城市按钮的
        // 真实布局位置反推分组标题的布局位置
        var top = group.offsetTop;
        var next = group.nextElementSibling;
        if (next) { top = next.offsetTop - group.offsetHeight; }
        bodyEl.scrollTo({ top: Math.max(0, top - 6), behavior: "smooth" });
      }
      highlight(b.dataset.letter);
    });
    bodyEl.addEventListener("scroll", function () {
      var top = bodyEl.scrollTop + 6;
      var cur = "";
      Array.prototype.forEach.call(bodyEl.querySelectorAll(".letter-group"), function (g) {
        if (g.offsetTop <= top) { cur = g.dataset.letter; }
      });
      highlight(cur);
    }, { passive: true });
  }

  /** 重建顶栏城市面板：按首字母分组渲染列表 + 生成右侧字母导航。 */
  function rebuildCityOptions() {
    var body = document.getElementById("cityListBody");
    var nav = document.getElementById("cityLetterNav");
    if (!body) { return; }
    var built = buildCityGroupsHtml();
    body.innerHTML = built.html;
    if (nav) { nav.innerHTML = buildLetterNavHtml(built.letters); }
  }

  function syncSelect(index) {
    var trigger = document.getElementById("selectTrigger");
    var body = document.getElementById("cityListBody");
    var city = DATA[index];
    if (trigger) {
      trigger.innerHTML = esc(city && city.name ? city.name : "—") + ' <i class="arrow"></i>';
    }
    if (body) {
      Array.prototype.forEach.call(body.querySelectorAll(".city-btn"), function (btn) {
        var on = Number(btn.dataset.index) === index;
        btn.classList.toggle("selected", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
  }

  function initCitySelect() {
    var wrap = document.getElementById("citySelectWrap");
    var trigger = document.getElementById("selectTrigger");
    var body = document.getElementById("cityListBody");
    var nav = document.getElementById("cityLetterNav");
    if (!wrap || !trigger || !body || !nav) { return; }

    bindLetterNav(body, nav);

    function positionPanel() {
      // 面板宽 350px、右对齐触发器；窄屏下触发器偏左时右移贴边不溢出
      var panel = document.getElementById("selectPanel");
      if (!panel) { return; }
      var w = panel.offsetWidth;
      var left = wrap.getBoundingClientRect().right - w;
      var d = Math.min(Math.max(0, 8 - left), Math.max(0, window.innerWidth - 8 - (left + w)));
      panel.style.right = d > 0 ? (-d) + "px" : "";
    }
    function open() {
      wrap.classList.add("open");
      trigger.setAttribute("aria-expanded", "true");
      positionPanel();
      var sel = body.querySelector(".city-btn.selected") || body.querySelector(".city-btn");
      if (sel) {
        sel.focus({ preventScroll: true });
        body.scrollTop = Math.max(0, sel.offsetTop - body.clientHeight / 2 + sel.offsetHeight / 2);
      }
    }
    function close() {
      wrap.classList.remove("open");
      trigger.setAttribute("aria-expanded", "false");
    }
    function choose(btn) {
      if (!btn) { return; }
      var raw = btn.dataset.index;
      if (raw === undefined || raw === "") { return; }
      var idx = Number(raw);
      if (!DATA[idx]) { return; }
      close();
      trigger.focus();

      // 先瞬显本地快照，切换手感零等待
      renderAll(idx, true);
      syncSelect(idx);

      // 再静默秒抓该城最新数据：成功后原位替换；仍停在该城才重绘（不闪烁）
      fetchLiveCity(DATA[idx].name).then(function (fresh) {
        replaceCityData(fresh);
        if (state.cityIndex === idx) { renderAll(idx, false); }
      }).catch(function () { /* 跨域/断网静默，沿用本地快照 */ });
    }

    trigger.addEventListener("click", function (e) {
      e.stopPropagation();
      if (wrap.classList.contains("open")) { close(); } else { open(); }
    });

    body.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".city-btn[data-index]") : null;
      choose(btn);
    });

    document.addEventListener("click", function (e) {
      if (!wrap.contains(e.target)) { close(); }
    });

    trigger.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        if (wrap.classList.contains("open")) { close(); } else { open(); }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        open();
      } else if (e.key === "Escape") {
        close();
      }
    });

    body.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(body.querySelectorAll(".city-btn[data-index]"));
      var cur = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        var n = items[Math.min(items.length - 1, cur + 1)];
        if (n) { n.focus(); }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        var p = items[Math.max(0, cur - 1)];
        if (p) { p.focus(); }
      } else if (e.key === "Escape") {
        close();
        trigger.focus();
      } else if (e.key === "Tab") {
        close();
      }
    });
  }

  /* ------------------------------------------------------------------
   * 通用 A-Z 城市选择面板（模态）：openCityPicker(title, callback)。
   * 列表内置「无（不展示）」项（回调收到空串）；选城后回调城市名并关闭。
   * DOM 在 #app 之外，空态恢复骨架不会丢失；遮罩 / × / Esc 均可关闭。
   * ------------------------------------------------------------------ */
  var cityPickerBound = false;
  var cityPickerCallback = null;
  var cityPickerReturnFocus = null;
  var cityPickerMode = "single";        // "single" 选一个即关 / "multi" 多选 + 底部确认
  var cityPickerOnConfirm = null;
  var cityPickerPicked = [];

  function updatePickerCount() {
    var cnt = document.getElementById("cityPickerCount");
    if (cnt) { cnt.textContent = cityPickerPicked.length ? "已选 " + cityPickerPicked.length + " 个" : "未选择"; }
    var selAll = document.getElementById("cityPickerSelectAll");
    if (selAll) {
      var total = document.querySelectorAll("#pickCityList .city-btn[data-name]").length;
      var allOn = total > 0 && cityPickerPicked.length === total;
      selAll.textContent = allOn ? "取消全选" : "全选";
      selAll.setAttribute("aria-pressed", allOn ? "true" : "false");
    }
  }

  /** 全选 / 取消全选：只改当前列表内候选按钮的勾选态（当前城市与已订阅
   *  城市不在候选列表中，天然不会被选中）。 */
  function togglePickerSelectAll() {
    var btns = Array.prototype.slice.call(document.querySelectorAll("#pickCityList .city-btn[data-name]"));
    if (!btns.length) { return; }
    var allOn = cityPickerPicked.length === btns.length;
    cityPickerPicked = allOn ? [] : btns.map(function (b) { return b.dataset.name; });
    btns.forEach(function (b) {
      var on = !allOn;
      b.classList.toggle("selected", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    updatePickerCount();
  }

  function closeCityPicker() {
    var el = document.getElementById("cityPicker");
    var footer = document.getElementById("cityPickerFooter");
    if (footer) { footer.hidden = true; }
    cityPickerMode = "single";
    cityPickerOnConfirm = null;
    cityPickerPicked = [];
    if (!el || !el.classList.contains("open")) { return; }
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
    document.body.classList.remove("city-picker-open");
    if (cityPickerReturnFocus && cityPickerReturnFocus.focus) {
      cityPickerReturnFocus.focus({ preventScroll: true });
    }
    cityPickerReturnFocus = null;
    cityPickerCallback = null;
  }

  /** opts（可选）：noneLabel 覆盖首项文案（传 null 不显示）；
   *  excludeName 覆盖默认排除（默认排除当前主城市；空串 = 不排除）；
   *  markedNames / markedLabel → 标记已订阅城市（仍可点击，由回调提示）；
   *  mode: "multi" → 多选态（勾选不关窗，底部确认/取消，回调走 onConfirm）；
   *  candidateNames → 仅列出数组内城市（批量场景的候选名单）。 */
  function openCityPicker(title, callback, opts) {
    var el = document.getElementById("cityPicker");
    var body = document.getElementById("pickCityList");
    var nav = document.getElementById("pickLetterNav");
    var head = document.getElementById("cityPickerTitle");
    var footer = document.getElementById("cityPickerFooter");
    if (!el || !body || !nav) { return; }
    opts = opts || {};
    cityPickerMode = opts.mode === "multi" ? "multi" : "single";
    cityPickerCallback = callback || null;
    cityPickerOnConfirm = opts.onConfirm || null;
    cityPickerPicked = [];
    cityPickerReturnFocus = document.activeElement;

    if (head) { head.textContent = title || "选择城市"; }
    var built = buildCityGroupsHtml({
      noneLabel: opts.noneLabel === undefined ? "无（不展示）" : opts.noneLabel,
      excludeName: opts.excludeName === undefined
        ? (DATA[state.cityIndex] ? DATA[state.cityIndex].name : "")
        : opts.excludeName,
      candidateNames: opts.candidateNames || null,
      markedNames: opts.markedNames || null,
      markedLabel: opts.markedLabel || ""
    });
    body.innerHTML = built.html;
    nav.innerHTML = buildLetterNavHtml(built.letters);
    body.scrollTop = 0;
    Array.prototype.forEach.call(nav.querySelectorAll(".letter-btn"), function (b) {
      b.classList.remove("active");
    });

    if (footer) {
      footer.hidden = cityPickerMode !== "multi";
      if (cityPickerMode === "multi") { updatePickerCount(); }
    }

    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    document.body.classList.add("city-picker-open");

    var first = body.querySelector(".city-btn");
    if (first) { first.focus({ preventScroll: true }); }
  }

  function initCityPicker() {
    var el = document.getElementById("cityPicker");
    var body = document.getElementById("pickCityList");
    var nav = document.getElementById("pickLetterNav");
    if (!el || !body || !nav || cityPickerBound) { return; }
    cityPickerBound = true;

    bindLetterNav(body, nav);

    el.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("[data-picker-close]")) {
        closeCityPicker();
      }
    });

    body.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".city-btn") : null;
      if (!btn) { return; }
      var name = btn.dataset.name || "";
      if (cityPickerMode === "multi") {
        /* 多选态：点一下勾选/取消，不关窗；空名项（无）在多选中不展示 */
        if (!name) { return; }
        var pos = cityPickerPicked.indexOf(name);
        if (pos >= 0) { cityPickerPicked.splice(pos, 1); } else { cityPickerPicked.push(name); }
        var on = cityPickerPicked.indexOf(name) >= 0;
        btn.classList.toggle("selected", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
        updatePickerCount();
        return;
      }
      var cb = cityPickerCallback;
      closeCityPicker();
      if (cb) { cb(name); }
    });

    el.addEventListener("click", function (e) {
      if (!e.target.closest) { return; }
      /* 底部操作条：取消 = 本次勾选作废；确认 = 交出勾选名单（由调用方落盘） */
      if (e.target.closest("#cityPickerCancel")) { closeCityPicker(); return; }
      if (e.target.closest("#cityPickerSelectAll")) { togglePickerSelectAll(); return; }
      if (e.target.closest("#cityPickerConfirm")) {
        var picked = cityPickerPicked.slice();
        var done = cityPickerOnConfirm;
        closeCityPicker();
        if (done) { done(picked); }
      }
    });

    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeCityPicker(); }
    });
  }

  /* ------------------------------------------------------------------
   * 多页 Tab（switchTab）：Tab 高亮 + .app-page 显隐 + aria 同步 +
   * 滚动条归位，五页统一由 initTabs 绑定。图表页隐藏时宽度为 0，
   * 趋势折线切到该页可见后再重绘；实况页同理重算弧形时间轴坐标。
   * 刷新按钮与城市下拉位于 #app 之外的顶栏，不受页面切换影响。
   * ------------------------------------------------------------------ */
  var PAGE_NAMES = ["live", "chart", "index", "compare", "events"];

  function switchTab(name) {
    if (PAGE_NAMES.indexOf(name) < 0) { return; }
    Array.prototype.forEach.call(document.querySelectorAll(".app-tab"), function (btn) {
      var on = btn.dataset.page === name;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    PAGE_NAMES.forEach(function (p) {
      var el = document.getElementById("page-" + p);
      if (el) { el.classList.toggle("active", p === name); }
    });
    window.scrollTo(0, 0);
    if (name === "chart") {
      renderTrend(currentCity());
      var ht = document.getElementById("hourlyTrack");
      if (ht) { ht.scrollTo({ left: 0, behavior: "auto" }); }
    } else if (name === "live") {
      updateArc(currentCity());   // 隐藏期间宽度为 0，切回可见后再定位
      fitHeroTemp();
      applySkyBackground(currentCity());   // 按当前 hero 宽度重定位天体弧线
    } else if (name === "compare") {
      renderMap();   // 隐藏状态下 ECharts 无法计算宽高，切到本页再渲染
    }
  }

  function initTabs() {
    Array.prototype.forEach.call(document.querySelectorAll(".app-tab"), function (btn) {
      btn.addEventListener("click", function () { switchTab(btn.dataset.page); });
    });
  }

  /* ------------------------------------------------------------------
   * 页面内联动（事件委托绑定在 #app 上，仅一次；#app 元素本身在
   * renderEmpty/恢复骨架时不会被替换，委托始终有效）：
   *   · 事件筛选芯片 → 更新 state.eventsFilter 并重渲染事件流；
   *   · 事件卡片 → 非当前城市：切换该城数据（事件流立刻以该城置顶）；
   *     当前城市：仅「查看实况」按钮生效；
   *   · 事件卡「查看实况」按钮 → 选中该城并切回实况页；
   *   · 对比行点击 / Enter / 空格 → 订阅行升级为当前城市（不跳页）；
   *     当前城市行 → renderAll 选中该城 → 跳转图表页；
   *   · 逐小时卡片点击 → .now 高亮转移 + 轨道平滑居中到该列
   *     （钳制 [0, maxScroll]：首列回 0、末列贴最右）；
   *   · 指数页 3 个对比城市下拉 change → updateCompareSlot 渲染/收起对应
   *     对比列（与当前城市重复或槽间重复 → 自动清空 + 提示）。
   * ------------------------------------------------------------------ */
  function selectCityByName(name) {
    for (var i = 0; i < DATA.length; i++) {
      if (DATA[i] && DATA[i].name === name) {
        if (i !== state.cityIndex) { renderAll(i, true); }
        syncSelect(i);
        return true;
      }
    }
    return false;
  }

  function bindPageDelegation() {
    var appEl = document.getElementById("app");
    if (!appEl) { return; }

    appEl.addEventListener("click", function (e) {
      if (!e.target.closest) { return; }

      var f = e.target.closest(".events-filter");
      if (f) {
        state.eventsFilter = f.dataset.filter || "all";
        renderEvents(currentCity().name);
        return;
      }

      var card = e.target.closest(".event-card");
      if (card) {
        var city = card.dataset.city;
        if (!city) { return; }
        if (e.target.closest(".event-go")) {
          // 「查看实况」按钮：切换该城数据并跳转实况页
          selectCityByName(city);
          switchTab("live");
        } else if (city !== (currentCity() ? currentCity().name : "")) {
          // 点击非当前城市的事件卡片：切换该城数据；
          // renderAll 内部重渲染事件流 → 该城事件立刻置顶
          selectCityByName(city);
        }
        return;
      }

      /* 订阅卡片的「移除」按钮：先于 .compare-row 分支拦截，
         避免移除操作误触发「切换城市并跳转图表页」 */
      var rmBtn = e.target.closest(".compare-remove");
      if (rmBtn) {
        removeSubscribedCity(rmBtn.getAttribute("data-city"));
        return;
      }

      /* 解锁后的批量入口：多选面板勾选 → 底部「确认」才落盘，「取消」丢弃。
         候选名单：批量订阅 = 全部城市 − 当前 − 已订阅；批量删除 = 订阅列表。 */
      if (e.target.closest("#batchSubscribeBtn")) {
        var subsB = getSubscribedCities();
        var curB = currentCity() ? currentCity().name : "";
        var candidates = DATA.filter(function (c) {
          return c && c.name && c.name !== curB && subsB.indexOf(c.name) < 0;
        }).map(function (c) { return c.name; });
        if (!candidates.length) { showSubscribeHint("所有城市都已订阅"); return; }
        openCityPicker("批量订阅城市（可多选）", null, {
          mode: "multi",
          noneLabel: null,
          excludeName: "",
          candidateNames: candidates,
          onConfirm: batchSubscribeCities
        });
        return;
      }

      if (e.target.closest("#batchRemoveBtn")) {
        var subsD = getSubscribedCities();
        if (!subsD.length) { showSubscribeHint("暂无订阅城市可删除"); return; }
        openCityPicker("批量删除订阅（可多选）", null, {
          mode: "multi",
          noneLabel: null,
          excludeName: "",
          candidateNames: subsD.slice(),
          onConfirm: batchRemoveCities
        });
        return;
      }

      /* 对比模块「订阅城市」入口：打开与搜索城市一致的 A-Z 面板。
         游客满 2 个时点击 → 上限提示弹窗（移除已订阅 / 解锁VIP）。 */
      if (e.target.closest("#compareSubscribeBtn")) {
        var subsNow = getSubscribedCities();
        if (!subscribeUnlocked && subsNow.length >= SUBSCRIBE_MAX) {
          openUnlockModal("limit");
          return;
        }
        openCityPicker("订阅对比城市", function (name) {
          addSubscribedCity(name);
        }, {
          noneLabel: null,
          excludeName: "",                      // 保留全量城市，选中当前城市由校验提示
          markedNames: subsNow.slice(),
          markedLabel: "（已订阅）"
        });
        return;
      }

      var row = e.target.closest(".compare-row");
      if (row) {
        var idx = parseInt(row.getAttribute("data-index"), 10);
        if (!isNaN(idx) && idx >= 0 && idx < DATA.length && DATA[idx]) {
          var rowName = DATA[idx].name;
          var curNow = currentCity() ? currentCity().name : "";
          if (rowName !== curNow && getSubscribedCities().indexOf(rowName) >= 0) {
            // 订阅行：升级为当前城市（旧当前城市进订阅列表），停留在对比页
            promoteSubscribedCity(rowName);
          } else {
            // 当前城市行：保持原行为 —— 切换数据并跳转图表页
            state.cityIndex = idx;
            renderAll(idx, true);
            syncSelect(idx);
            switchTab("chart");
          }
        }
        return;
      }

      /* 指数页对比槽触发器：打开通用 A-Z 面板（内置「无（不展示）」项），
         选定后由 updateCompareSlot 更新触发器文本并渲染/复位对应列 */
      var slotBtn = e.target.closest(".compare-trigger");
      if (slotBtn) {
        var slot = slotBtn.dataset.slot;
        openCityPicker("选择对比城市 " + slot, function (name) {
          updateCompareSlot(slot, name);
        });
        return;
      }

      /* 逐小时卡片点击居中：.now 全部移除后加到被点列上。
         .hourly-track 设了 position:relative（offsetParent），
         col.offsetLeft 即以轨道为基准；目标 = 列中心 − 轨道半宽，
         越界钳制到 [0, maxScroll]（首列回 0、末列贴最右），
         然后 smooth 平滑居中，风琴式归中不贴边。 */
      var col = e.target.closest(".hourly-col");
      if (col) {
        var track = document.getElementById("hourlyTrack");
        if (!track) { return; }
        Array.prototype.forEach.call(track.querySelectorAll(".hourly-col.now"), function (c) {
          c.classList.remove("now");
        });
        col.classList.add("now");

        var target = col.offsetLeft - (track.clientWidth / 2) + (col.clientWidth / 2);
        var maxScroll = track.scrollWidth - track.clientWidth;
        target = Math.max(0, Math.min(maxScroll, target));
        track.scrollTo({ left: target, behavior: REDUCED ? "auto" : "smooth" });
        return;
      }
    });

    /* 对比行/事件卡 tabindex=0，补键盘操作（Enter / 空格等价点击）；
       卡内「查看实况」按钮交给原生键盘激活，不重复处理 */
    appEl.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") { return; }
      var t = e.target.closest ? e.target.closest(".compare-row, .event-card") : null;
      if (t && !e.target.closest(".event-go") && !e.target.closest(".compare-remove")) {
        e.preventDefault();
        t.click();
      }
    });
  }

  /* ------------------------------------------------------------------
   * 数据引导：读取 window.WEATHER_DATA / WEATHER_META → 拼音排序 →
   * 重建城市下拉 → Footer 时效 → 全量渲染。
   * keepCityName 非空时优先选中该城市（刷新后保留之前的选择），
   * 找不到再回退「北京」、最后回退第 0 城。数据为空时 renderEmpty
   * 接管页面并返回 false。
   * ------------------------------------------------------------------ */
  function bootstrapData(keepCityName) {
    DATA = window.WEATHER_DATA;
    META = window.WEATHER_META;

    var meta = document.getElementById("footerMeta");

    if (!Array.isArray(DATA) || !DATA.length) {
      renderEmpty();
      return false;
    }

    // 首次加载/刷新成功后恢复曾被 renderEmpty 隐藏/禁用的控件
    document.body.classList.remove("is-empty");
    if (meta) { meta.style.display = ""; }

    // 空态曾清空 #app：恢复看板骨架，并把一次性绑定标记复位，
    // 后面 ensureAppBound 会重新绑定到新节点上
    var appEl = document.getElementById("app");
    if (!document.getElementById("cardHourly") && APP_HTML) {
      appEl.innerHTML = APP_HTML;
      appBound = false;
    }

    // 城市按拼音排序（A2）：Intl.Collator zh-Hans-CN，阿勒泰排第一、郑州最后；
    // 就地排序，下拉框/城市对比/默认城市共用同一顺序；Collator 不可用则保持原序
    try {
      var collator = new Intl.Collator("zh-Hans-CN", { sensitivity: "base" });
      DATA.sort(function (a, b) { return collator.compare(a.name || "", b.name || ""); });
    } catch (e) { /* 排序失败不阻塞渲染 */ }

    renderFooterMeta();

    // 城市下拉重建：直接遍历 DATA
    rebuildCityOptions();

    // 默认选中：优先保留切换前的城市，其次「北京」，最后回退第 0 城
    var defaultIndex = 0;
    var candidates = [keepCityName, "北京"];
    for (var k = 0; k < candidates.length; k++) {
      if (!candidates[k]) { continue; }
      var hit = -1;
      for (var di = 0; di < DATA.length; di++) {
        if (DATA[di] && DATA[di].name === candidates[k]) { hit = di; break; }
      }
      if (hit >= 0) { defaultIndex = hit; break; }
    }

    buildHourlyTabs();   // 旧标签按钮随 innerHTML 移除，其监听器一并回收

    // 3 个对比槽重建（选择器排除当前城市，见 openCityPicker）；若之前选了
    // 对比城市且它不是当前城市，则各自恢复选择（renderAll 的 !switched
    // 分支会据此把各对比列重渲染一遍，保持刷新后对比不丢）
    var prevCompare = {};
    for (var cs = 0; cs < COMPARE_SLOTS.length; cs++) {
      prevCompare[COMPARE_SLOTS[cs]] = compareTriggerValue(COMPARE_SLOTS[cs]);
    }
    for (var cs2 = 0; cs2 < COMPARE_SLOTS.length; cs2++) {
      var prev = prevCompare[COMPARE_SLOTS[cs2]];
      if (prev && prev !== DATA[defaultIndex].name && cityByName(prev)) {
        updateCompareSlot(COMPARE_SLOTS[cs2], prev);
      } else {
        updateCompareSlot(COMPARE_SLOTS[cs2], "");
      }
    }

    renderAll(defaultIndex, false);   // renderAll 内部已含 renderEvents(城市名)
    syncSelect(defaultIndex);   // 下拉触发器显示与渲染城市保持一致

    ensureAppBound();    // 看板骨架存在时才绑定，空态恢复路径同样生效

    // 云端众包快照：异步拉取，若有更新则在后台静默重绘一次
    pullCloudWeather();
    return true;
  }

  /* ------------------------------------------------------------------
   * 实时刷新辅助：Open-Meteo 响应 → data.js 同构组装（单位换算、
   * 风向角度转中文、WMO 代码转中文），全部城市抓取成功才应用。
   * ------------------------------------------------------------------ */

  /** 数值四舍五入到 1 位小数；缺失值保持 null（页面渲染为「—」）。 */
  function round1(v) {
    return (v === null || v === undefined || isNaN(Number(v))) ? null : Math.round(Number(v) * 10) / 10;
  }

  /** 数组逐项转换；缺失数组返回 []（缺失值纪律）。 */
  function mapArr(arr, fn) {
    if (!Array.isArray(arr)) { return []; }
    return arr.map(function (v) { return fn(v); });
  }

  /** 风向角度 → 中文八方位（45° 一档，0°/360°→北风）；缺失返回「—」。 */
  function dirText(deg) {
    if (deg === null || deg === undefined || isNaN(Number(deg))) { return "—"; }
    return WIND_DIRS[Math.round(Number(deg) / 45) % 8];
  }

  /** '2026-11-27T08:00' → '08:00'。 */
  function hhmm(iso) { return String(iso || "").slice(11, 16); }

  /** 能见度 m → km（1 位小数）；缺失返回 null。 */
  function visKm(v) {
    return (v === null || v === undefined || isNaN(Number(v))) ? null : round1(Number(v) / 1000);
  }

  /** Open-Meteo forecast + air-quality 原始响应 → data.js 城市结构。 */
  function apiToCity(name, fc, aq) {
    var cur = fc.current || {};
    var hour = fc.hourly || {};
    var day = fc.daily || {};
    var airCur = (aq && aq.current) || {};
    var code = cur.weather_code;

    return {
      name: name,
      current: {
        temp: round1(cur.temperature_2m),
        feelsLike: round1(cur.apparent_temperature),
        humidity: round1(cur.relative_humidity_2m),
        pressure: round1(cur.surface_pressure),
        visibility: visKm(cur.visibility),
        uv: round1(cur.uv_index),
        windSpeed: round1(cur.wind_speed_10m),
        windDir: dirText(cur.wind_direction_10m),
        weatherText: WMO_TEXT[code] !== undefined ? WMO_TEXT[code] : "未知",
        weatherCode: code,
        dewPoint: round1(cur.dew_point_2m)
      },
      hourly: {
        time: mapArr(hour.time, hhmm),
        temp: mapArr(hour.temperature_2m, round1),
        precipProb: mapArr(hour.precipitation_probability, round1),
        weatherCode: mapArr(hour.weather_code, function (v) { return v; }),
        uv: mapArr(hour.uv_index, round1),
        windSpeed: mapArr(hour.wind_speed_10m, round1),
        humidity: mapArr(hour.relative_humidity_2m, round1),
        visibility: mapArr(hour.visibility, visKm),
        cloudCover: mapArr(hour.cloud_cover, round1),
        pressure: mapArr(hour.surface_pressure, round1),
        feelsLike: mapArr(hour.apparent_temperature, round1),
        precipitation: mapArr(hour.precipitation, round1)
      },
      daily: {
        date: mapArr(day.time, function (v) { return String(v || "").slice(0, 10); }),
        tempMax: mapArr(day.temperature_2m_max, round1),
        tempMin: mapArr(day.temperature_2m_min, round1),
        weatherCode: mapArr(day.weather_code, function (v) { return v; }),
        precipProb: mapArr(day.precipitation_probability_max, round1),
        sunrise: mapArr(day.sunrise, hhmm),
        sunset: mapArr(day.sunset, hhmm)
      },
      air: {
        usAqi: round1(airCur.us_aqi),
        euAqi: null,
        pm25: round1(airCur.pm2_5),
        pm10: round1(airCur.pm10),
        ozone: round1(airCur.ozone),
        no2: round1(airCur.nitrogen_dioxide),
        so2: round1(airCur.sulphur_dioxide),
        co: round1(airCur.carbon_monoxide),
        pollen: { alder: null, birch: null, grass: null, mugwort: null, olive: null, ragweed: null }
      },
      history: { sameDayMax: [], sameDayMin: [] },
      observed_at: new Date().toISOString()
    };
  }

  /** fetch + HTTP 状态检查 + JSON 解析。 */
  function fetchJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) { throw new Error("HTTP " + res.status + "：" + url); }
      return res.json();
    });
  }

  /* ------------------------------------------------------------------
   * 单城实时刷新：只抓「当前城市」的 forecast + air-quality（共 2 个
   * 请求），用新对象原位替换 DATA 中的同城对象，再 renderAll 重绘。
   * 彻底放弃「一次抓全部城市」，从根上消除 429 限流。
   * ------------------------------------------------------------------ */

  /** 抓一座城市：坐标 → 2 个接口 → apiToCity 同构对象。 */
  function fetchLiveCity(cityName) {
    var coord = CITY_COORDS[cityName];
    if (!coord) {
      return Promise.reject(new Error("缺少城市坐标：" + cityName));
    }
    var fcUrl = LIVE_FORECAST_URL
      .replace("{lat}", coord[0]).replace("{lon}", coord[1]);
    var aqUrl = LIVE_AIR_URL
      .replace("{lat}", coord[0]).replace("{lon}", coord[1]);
    return Promise.all([fetchJson(fcUrl), fetchJson(aqUrl)])
      .then(function (pair) { return apiToCity(cityName, pair[0], pair[1]); });
  }

  /** 新数据到位：原位替换同城对象，成功后静默上传云端，返回其下标。 */
  function replaceCityData(city) {
    var idx = findCityIndex(city.name);
    if (idx >= 0) {
      DATA[idx] = city;          // 原位替换：索引不变，state.cityIndex 依旧有效
      window.WEATHER_DATA = DATA;
      uploadCityWeather(city);   // 众包写入：失败静默，不影响本地展示
    }
    return idx;
  }

  /** Bmob 众包上传（SDK 通道）：保存某城新天气前，先删掉该 cityName 的全部
      旧记录再插入最新一条，保证 city_weather 表每城永远只有 1 条。
      ① equalTo 按 cityName 查询该城全部旧记录
      ② destroyAll 批量删除（挂载在 find() 返回的数组上）
      ③ set 字段后 save 插入最新记录
      SDK 缺失或任一环节失败 → 降级走原 REST 通道；全链路失败一律静默。 */
  async function uploadCityWeather(city) {
    if (!city || !city.name) { return; }
    if (!bmobSdk) {
      uploadCityWeatherRest(city);
      return;
    }
    try {
      // ① 按 cityName 查询全部旧记录
      var oldQuery = bmobSdk.Query("city_weather");
      oldQuery.equalTo("cityName", "==", city.name);
      var oldRows = await oldQuery.find();

      // ② 批量删除旧记录，保证每城只留最新一条
      if (oldRows && oldRows.length && typeof oldRows.destroyAll === "function") {
        await oldRows.destroyAll();
        console.log("[Bmob] 删除「" + city.name + "」旧记录 " + oldRows.length + " 条");
      } else {
        console.log("[Bmob]「" + city.name + "」无旧记录，直接新增");
      }

      // ③ 插入最新一条（字段保持 cityName + weatherJSON 不变）
      var newQuery = bmobSdk.Query("city_weather");
      newQuery.set("cityName", city.name);
      newQuery.set("weatherJSON", JSON.stringify(city));
      await newQuery.save();
      console.log("[Bmob] 保存「" + city.name + "」天气成功");
    } catch (err) {
      console.warn("[Bmob] SDK 保存「" + city.name + "」失败，降级 REST", err);
      uploadCityWeatherRest(city);
    }
  }

  /** 原 REST 通道（SDK 不可用时的兜底）：先查询，有记录 PUT 覆盖，无记录 POST 新增。 */
  function uploadCityWeatherRest(city) {
    if (!city || !city.name) { return; }
    var where = encodeURIComponent(JSON.stringify({ cityName: city.name }));

    fetch(BMOB_CLASSES_URL + "?where=" + where, { headers: BMOB_HEADERS })
      .then(function (res) { return res.json(); })
      .then(function (json) {
        var body = JSON.stringify({
          cityName: city.name,
          weatherJSON: JSON.stringify(city)
        });
        var hit = json && json.results && json.results[0];

        if (hit && hit.objectId) {
          return fetch(BMOB_CLASSES_URL + "/" + hit.objectId, {
            method: "PUT",
            headers: BMOB_HEADERS,
            body: body
          });
        }
        return fetch(BMOB_CLASSES_URL, {
          method: "POST",
          headers: BMOB_HEADERS,
          body: body
        });
      })
      .catch(function () { /* 静默：云端不可用沿用本地数据 */ });
  }

  /** Bmob 众包读取：拉云端快照，observed_at 比本地新的覆盖本地；
      有覆盖才重绘一次（静默，不切换用户当前城市）。 */
  function pullCloudWeather() {
    fetch(BMOB_CLASSES_URL + "?limit=1000", { headers: BMOB_HEADERS })
      .then(function (res) { return res.json(); })
      .then(function (json) {
        var list = (json && json.results) || [];
        var changed = false;

        list.forEach(function (item) {
          if (!item || !item.weatherJSON) { return; }
          var cloud;
          try { cloud = JSON.parse(item.weatherJSON); } catch (e) { return; }
          if (!cloud || !cloud.name) { return; }

          var idx = findCityIndex(cloud.name);
          if (idx < 0) { return; }

          var localTime = Date.parse(DATA[idx].observed_at) || 0;
          var cloudTime = Date.parse(cloud.observed_at) || 0;
          if (cloudTime > localTime) {
            DATA[idx] = cloud;   // 直接赋值：不再走 replaceCityData，避免重复上传
            changed = true;
          }
        });

        if (changed) {
          window.WEATHER_DATA = DATA;
          renderAll(state.cityIndex, false);
        }
      })
      .catch(function () { /* 静默：云端不可达沿用本地快照 */ });
  }

  /* ------------------------------------------------------------------
   * 刷新按钮：只刷新当前选中的 1 座城市（2 个请求），成功后原位替换
   * 该城数据并 renderAll(state.cityIndex, false)；加载期间禁用 +
   * .is-spinning，失败弹窗说明原因，页面保留上一次的数据。
   * ------------------------------------------------------------------ */
  function showRefreshError(err) {
    console.error("实时刷新失败：", err);
    window.alert(
      "浏览器安全策略限制了直接双击打开的跨域请求，请使用 VS Code Live Server 运行，或运行 Python 爬虫更新本地数据"
    );
  }

  function initRefresh() {
    var btn = document.getElementById("refreshBtn");
    if (!btn) { return; }
    var busy = false;

    btn.addEventListener("click", function () {
      if (busy) { return; }
      var city = currentCity();
      if (!city) { return; }
      busy = true;
      btn.disabled = true;
      btn.classList.add("is-spinning");

      fetchLiveCity(city.name).then(function (fresh) {
        replaceCityData(fresh);
        renderAll(state.cityIndex, false);   // 同城刷新：对比列保持不动
        lastLiveUpdateTime = new Date();     // 仅记录实时刷新时刻，不动基准时间
        renderFooterMeta();
      }).catch(function (err) {
        showRefreshError(err);
      }).then(function () {
        busy = false;
        btn.disabled = false;
        btn.classList.remove("is-spinning");
      });
    });
  }

  /* ------------------------------------------------------------------
   * 自动静默刷新：每轮只抓当前城市的 1 组数据（2 个请求），成功则
   * 原位替换并重绘；断网 / 跨域 / file:// 打开等失败一律静默，沿用
   * 旧数据。请求期间用户若切了城，只更新数据不回绘，避免把用户选中
   * 的城市冲掉。console.log('自动刷新成功') 便于答辩时观察。
   * ------------------------------------------------------------------ */
  function autoSilentRefresh() {
    try {
      var city = currentCity();
      if (!city || !CITY_COORDS[city.name]) { return; }
      var targetIdx = state.cityIndex;
      var targetName = city.name;

      fetchLiveCity(targetName).then(function (fresh) {
        replaceCityData(fresh);
        lastLiveUpdateTime = new Date();
        renderFooterMeta();
        var now = currentCity();
        // 防乱跳：仍停留在同一座城市才重绘
        if (state.cityIndex === targetIdx && now && now.name === targetName) {
          renderAll(targetIdx, false);
        }
        console.log("自动刷新成功：" + targetName);
      }).catch(function () { /* 静默：沿用本地快照 */ });
    } catch (e) { /* 同步异常同样静默，不影响首屏渲染 */ }
  }

  /* ------------------------------------------------------------------
   * 初始化
   * ------------------------------------------------------------------ */
  function init() {
    initTheme();

    var now = new Date();
    document.getElementById("topbarDate").textContent =
      now.getFullYear() + "年" + (now.getMonth() + 1) + "月" + now.getDate() + "日 星期" + WEEK[now.getDay()];

    // 自定义城市下拉 + 多页 Tab + 页面内联动委托：监听只绑定一次，
    // bootstrapData 只重建选项；联动委托挂在 #app 上，空态恢复后依然有效
    initCitySelect();
    initCityPicker();
    initTabs();
    bindPageDelegation();

    // 刷新按钮位于顶栏（#app 之外，空态也不会被移除），始终绑定
    initRefresh();
    initLocate();
    initFeedback();
    initUnlockModal();

    // 弧形时间轴心跳：每分钟重算一次（0.5s 缓动平滑移动，24:00 回起点）；
    // 实况页隐藏时 updateArc 内部直接跳过
    setInterval(function () { updateArc(currentCity()); }, 60000);

    if (!bootstrapData(null)) {
      return;   // 无数据快照：renderEmpty 已接管页面，看板交互不绑定
    }

    // 浏览器定位：异步拿到最近城市后切换（失败/拒绝静默忽略，不阻塞首屏）
    locateNearestCity();

    // 每 90 秒静默刷新一次（autoSilentRefresh 内部失败静默，沿用本地数据）
    setInterval(function () {
      if (typeof autoSilentRefresh === "function") { autoSilentRefresh(); }
    }, 90000);

    // 首屏本地数据渲染完毕 1 秒后自动静默刷新一次（失败静默沿用本地数据）
    setTimeout(autoSilentRefresh, 1000);

    // 雾天鼠标擦除：只在实况页激活且 body.sky-fog 时把鼠标坐标写进
    // #fog-interaction（坐标相对 #page-live），CSS 用 radial-gradient
    // 蒙版在光标处挖出透明孔（其余区域仍是雾）
    document.addEventListener("mousemove", function (e) {
      var livePage = document.getElementById("page-live");
      var fogEl = document.getElementById("fog-interaction");
      if (livePage && livePage.classList.contains("active") &&
          document.body.classList.contains("sky-fog")) {
        if (fogEl) {
          var rect = livePage.getBoundingClientRect();
          var x = e.clientX - rect.left;
          var y = e.clientY - rect.top;
          fogEl.style.setProperty("--mouse-x", x + "px");
          fogEl.style.setProperty("--mouse-y", y + "px");
        }
      }
    }, { passive: true });
  }

  init();
})();
