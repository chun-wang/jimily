<template>
  <div class="w-full">
    <div class="md:h-16 mb-2 relative">
      <h4 class="hidden md:block text-center font-semibold text-foreground my-2">
        {{ title }}
      </h4>
      <span
        class="absolute left-0 top-0 text-xs text-primary-500 dark:text-primary-400 hover:text-primary-600 cursor-pointer rounded-md shadow-sm transition-colors"
        @click="toggleLegend()">
        {{ showLegend ? "隐藏图例" : "显示图例" }}
      </span>
    </div>

    <div v-show="noData" :style="`width: ${width}; height: ${height};`" class="flex items-center justify-center">
      <h3 class="text-lg text-red-500 font-medium">暂无数据</h3>
    </div>
    <div v-show="!noData" :id="chartId" :style="`width: ${width}; height: ${height};`"></div>
  </div>

  <!-- 流水表格对话框 -->
  <div v-if="showFlowTable" class="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
    @click="showFlowTable = false">
    <div class="w-full max-w-6xl max-h-[90vh] bg-white dark:bg-gray-800 rounded-lg shadow-xl overflow-hidden"
      @click.stop>
      <div class="flex justify-between items-center p-4 border-b border-gray-200 dark:border-gray-700">
        <h3 class="text-lg font-semibold text-foreground">
          流水详情
        </h3>
        <button @click="showFlowTable = false"
          class="px-4 py-2 bg-red-600 text-white rounded-md shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 transition-colors">
          关闭
        </button>
      </div>
      <div class="p-2 md:p-4 overflow-y-auto max-h-[calc(90vh-80px)]">
        <DatasFlowTable :query="query" v-if="showFlowTable" :actions="false" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import * as echarts from "echarts";
import { onMounted, ref, watch } from "vue";
import { dateFormater, miniFullscreen } from "@/utils/common";
import { doApi } from "@/utils/api";
import type { CommonChartData, CommonChartQuery } from "~/utils/model";
import DatasFlowTable from "@/components/datas/FlowTable.vue";

const themeStore = useThemeStore();
const isDark = computed(() => themeStore.isDark);

// 定义组件的props
interface Props {
  title: string;
  width: string;
  height: string;
  groupBy: string; // 分组字段 (fundAccount/industryType/attribution)
  startDay?: string;
  endDay?: string;
  flowType?: string;
  seriesName?: string; // 系列名称
  showLegend?: boolean; // 是否显示图例
  queryField?: string; // 点击时传递给FlowTable的查询字段名
  compareStartDay?: string; // 对比月份开始日期（可选）
  compareEndDay?: string; // 对比月份结束日期（可选）
}

const props = withDefaults(defineProps<Props>(), {
  seriesName: "数据分析",
  showLegend: true,
  queryField: "industryType",
});

// 生成唯一ID避免冲突
const chartId = ref(`commonBarDiv-${Math.random().toString(36).substr(2, 9)}`);

const chartParam = ref<CommonChartQuery & { groupBy: string }>({
  startDay: props.startDay,
  endDay: props.endDay,
  flowType: props.flowType,
  groupBy: props.groupBy,
});

const dataList: any[] = [];
const xAxisData: string[] = [];
const noData = ref(false);

const optionRef = ref<any>({
  tooltip: {
    trigger: "item", // 改为item触发，每个柱子独立
  },
  legend: {
    show: props.showLegend, // 根据props控制图例显示
    data: xAxisData, // 图例对应每个x轴数据项
    textStyle: {
      color: "#374151",
    },
  },
  toolbox: {
    feature: {
      // 下载按钮
      // saveAsImage: {}
    },
  },
  xAxis: {
    type: "category",
    data: xAxisData,
    axisLabel: {
      rotate: 45, // 标签旋转45度，防止重叠
      fontSize: 12,
    },
  },
  yAxis: {
    type: "value",
    name: "金额(元)",
  },
  series: [
    {
      name: props.seriesName,
      type: "bar",
      data: dataList, // 这里的数据需要包含name属性
      itemStyle: {
        color: "rgba(217,159,8, 0.9)", // 默认黄色（支出色）
        borderRadius: [4, 4, 0, 0], // 顶部圆角
      },
      label: {
        show: true,
        position: "top",
        fontSize: 12,
        formatter: function (params: any) {
          return Number(params.value).toFixed(2);
        },
      },
      emphasis: {
        itemStyle: {
          color: "rgba(217,159,8, 1)", // 悬停时的颜色
        },
      },
    },
  ],
});

let chartDiv: any;
let chart: echarts.ECharts;
let requestSerial = 0;

type BarValueField = "inSum" | "outSum" | "zeroSum";

type BarDatum = {
  name: string;
  value: string;
  accountId?: number | null;
  monthStartDay?: string;
  monthEndDay?: string;
};

const getValueField = (flowType?: string): BarValueField => {
  if (flowType === "收入") return "inSum";
  if (flowType === "支出") return "outSum";
  return "zeroSum";
};

const getBarColors = (flowType?: string) => {
  if (flowType === "支出") {
    return {
      normal: "rgba(217,159,8, 0.9)",
      emphasis: "rgba(217,159,8, 1)",
      compare: "rgba(217,159,8, 0.42)",
      compareEmphasis: "rgba(217,159,8, 0.65)",
    };
  }
  if (flowType === "收入") {
    return {
      normal: "rgba(76, 152, 112, 0.9)",
      emphasis: "rgba(76, 152, 112, 1)",
      compare: "rgba(76, 152, 112, 0.42)",
      compareEmphasis: "rgba(76, 152, 112, 0.65)",
    };
  }
  return {
    normal: "rgba(66, 66, 66, 0.9)",
    emphasis: "rgba(66, 66, 66, 1)",
    compare: "rgba(66, 66, 66, 0.42)",
    compareEmphasis: "rgba(66, 66, 66, 0.65)",
  };
};

const buildBarSeries = (
  name: string,
  data: BarDatum[],
  color: string,
  emphasisColor: string,
) => ({
  name,
  type: "bar",
  data,
  itemStyle: {
    color,
    borderRadius: [4, 4, 0, 0],
  },
  label: {
    show: true,
    position: "top",
    fontSize: 12,
    formatter: function (params: any) {
      const value = Number(params.value);
      return value > 0 ? value.toFixed(2) : "";
    },
  },
  emphasis: {
    itemStyle: {
      color: emphasisColor,
    },
  },
});

const formatMonthLabel = (day?: string): string => {
  const matched = String(day ?? "").match(/^(\d{4})-(\d{2})/);
  return matched ? `${matched[1]}年${Number(matched[2])}月` : "";
};

const applyLegendAndTheme = (legendData: string[]) => {
  optionRef.value.legend.data = legendData;
  optionRef.value.legend.textStyle.color = isDark.value
    ? "#e5e7eb"
    : "#374151";
};

const renderSingle = (
  res: CommonChartData[],
  query: CommonChartQuery & { groupBy: string },
) => {
  if (res.length === 0) {
    noData.value = true;
    chart?.clear();
    return;
  }

  noData.value = false;
  dataList.length = 0;
  xAxisData.length = 0;

  const field = getValueField(query.flowType);
  const sorted = [...res].sort(
    (a, b) => Number(b[field] ?? 0) - Number(a[field] ?? 0),
  );
  for (const data of sorted) {
    xAxisData.push(data.type);
    dataList.push({
      name: data.type,
      value: Number(data[field] ?? 0).toFixed(2),
      accountId: data.accountId,
    });
  }

  const colors = getBarColors(query.flowType);
  optionRef.value.series = [
    buildBarSeries(props.seriesName, dataList, colors.normal, colors.emphasis),
  ];
  optionRef.value.xAxis.data = xAxisData;
  optionRef.value.tooltip.trigger = "item";
  applyLegendAndTheme(xAxisData);
  optionRef.value.legend.tooltip = {
    show: true,
    formatter: (legend: any) => {
      for (const item of dataList) {
        if (item.name === legend.name) {
          return `${legend.name}: ${item.value}`;
        }
      }
      return legend.name;
    },
  };

  chart.clear();
  chart.setOption(optionRef.value);
};

const renderCompare = (
  current: CommonChartData[],
  previous: CommonChartData[],
  query: CommonChartQuery & { groupBy: string },
  compareStartDay: string,
  compareEndDay: string,
) => {
  const field = getValueField(query.flowType);
  const currentMap = new Map<string, number>();
  const previousMap = new Map<string, number>();

  for (const row of current) {
    const type = row.type || "未知";
    currentMap.set(type, (currentMap.get(type) ?? 0) + Number(row[field] ?? 0));
  }
  for (const row of previous) {
    const type = row.type || "未知";
    previousMap.set(
      type,
      (previousMap.get(type) ?? 0) + Number(row[field] ?? 0),
    );
  }

  const currentTypes = Array.from(currentMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([type]) => type);
  const previousOnly = Array.from(previousMap.entries())
    .filter(([type]) => !currentMap.has(type))
    .sort((a, b) => b[1] - a[1])
    .map(([type]) => type);
  const types = [...currentTypes, ...previousOnly];

  if (types.length === 0) {
    noData.value = true;
    chart?.clear();
    return;
  }

  noData.value = false;
  const currentLabel = formatMonthLabel(query.startDay) || "当前月";
  const previousLabel = formatMonthLabel(compareStartDay) || "上月";
  const currentData: BarDatum[] = types.map((type) => ({
    name: type,
    value: Number(currentMap.get(type) ?? 0).toFixed(2),
    monthStartDay: query.startDay,
    monthEndDay: query.endDay,
  }));
  const previousData: BarDatum[] = types.map((type) => ({
    name: type,
    value: Number(previousMap.get(type) ?? 0).toFixed(2),
    monthStartDay: compareStartDay,
    monthEndDay: compareEndDay,
  }));

  xAxisData.length = 0;
  xAxisData.push(...types);
  dataList.length = 0;
  dataList.push(...currentData);

  const colors = getBarColors(query.flowType);
  optionRef.value.series = [
    buildBarSeries(currentLabel, currentData, colors.normal, colors.emphasis),
    buildBarSeries(
      previousLabel,
      previousData,
      colors.compare,
      colors.compareEmphasis,
    ),
  ];
  optionRef.value.xAxis.data = xAxisData;
  optionRef.value.tooltip.trigger = "axis";
  applyLegendAndTheme([currentLabel, previousLabel]);
  optionRef.value.legend.tooltip = {
    show: true,
    formatter: (legend: any) => legend.name,
  };

  chart.clear();
  chart.setOption(optionRef.value);
};

const doQuery = async (
  query: CommonChartQuery & { groupBy: string },
  compareQuery?: { startDay?: string; endDay?: string },
) => {
  const serial = ++requestSerial;
  try {
    const current = await doApi.post<CommonChartData[]>(
      "api/entry/analytics/common",
      { ...query },
    );
    if (serial !== requestSerial) return;

    if (compareQuery?.startDay && compareQuery.endDay) {
      const previous = await doApi.post<CommonChartData[]>(
        "api/entry/analytics/common",
        {
          ...query,
          startDay: compareQuery.startDay,
          endDay: compareQuery.endDay,
        },
      );
      if (serial !== requestSerial) return;
      renderCompare(
        current || [],
        previous || [],
        query,
        compareQuery.startDay,
        compareQuery.endDay,
      );
      return;
    }

    renderSingle(current || [], query);
  } catch (error) {
    if (serial !== requestSerial) return;
    console.error("加载柱状图数据失败:", error);
    noData.value = true;
    chart?.clear();
  }
};

const showLegend = ref(props.showLegend);

const toggleLegend = () => {
  showLegend.value = !showLegend.value;
};

watch(showLegend, () => {
  optionRef.value.legend.show = showLegend.value;
  chart.setOption(optionRef.value);
});

// 监听日期范围变化；对比月份存在时同时查询两个月
watch(
  () => [
    props.startDay,
    props.endDay,
    props.compareStartDay,
    props.compareEndDay,
  ],
  ([startDay, endDay, compareStartDay, compareEndDay]) => {
    chartParam.value.startDay = startDay;
    chartParam.value.endDay = endDay;
    doQuery(
      chartParam.value,
      compareStartDay && compareEndDay
        ? { startDay: compareStartDay, endDay: compareEndDay }
        : undefined,
    );
  },
);

const query = ref();
const showFlowTable = ref(false);

onMounted(() => {
  // 根据图例显示设置调整布局
  if (!props.showLegend) {
    // 不显示图例时，可以给图表更多空间
    optionRef.value.legend.show = false;
  }

  chartDiv = document.getElementById(chartId.value);
  const oldInstance = echarts.getInstanceByDom(chartDiv);
  if (oldInstance) {
    oldInstance.dispose();
  }
  chart = echarts.init(chartDiv);
  chart.on("click", function (param: any) {
    const itemName = param.name || (param.data && param.data.name) || "";
    const d = param.data;
    const base: Record<string, unknown> = { ...chartParam.value };
    if (d && typeof d === "object" && "monthStartDay" in d) {
      base.startDay = d.monthStartDay as string | undefined;
      base.endDay = d.monthEndDay as string | undefined;
    }
    if (
      props.queryField === "accountId" &&
      d &&
      typeof d === "object" &&
      "accountId" in d &&
      d.accountId != null
    ) {
      base.accountId = d.accountId as number;
      base.accountUnassigned = false;
    } else if (
      props.queryField === "accountId" &&
      itemName === "未关联账户"
    ) {
      base.accountUnassigned = true;
      delete base.accountId;
    } else {
      base[props.queryField] = itemName;
    }
    query.value = base;
    showFlowTable.value = true;
  });
  doQuery(
    chartParam.value,
    props.compareStartDay && props.compareEndDay
      ? {
          startDay: props.compareStartDay,
          endDay: props.compareEndDay,
        }
      : undefined,
  );
});
</script>

<style scoped></style>
