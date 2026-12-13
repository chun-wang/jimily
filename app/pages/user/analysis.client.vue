<template>
  <div class="w-full">
    <!-- Content Area -->
    <div class="xl:max-w-[80vw] mx-auto w-full mt-2">
      <!-- Desktop & Tablet: Chart Carousel -->
      <div class="w-full" v-if="!loading">
        <div
          class="w-full bg-surface text-foreground rounded-lg shadow p-2 md:p-4 mb-4 border border-border"
        >
          <!-- Chart Container -->
          <div
            class="w-full flex flex-col md:flex-row justify-between md:space-x-4 space-y-4 md:space-y-0 rounded-md p-2"
          >
            <div class="w-full border-b md:border-b-0 md:border-r border-border">
              <DailyLineChart
                title="每日流水曲线"
                width="100%"
                height="300px"
              />
            </div>
            <div class="w-full">
              <MonthBar title="每月流水统计" width="100%" height="320px" />
            </div>
          </div>
        </div>
        <div
          class="w-full bg-surface text-foreground rounded-lg shadow p-2 md:p-4 mb-4 border border-border"
        >
          <!-- Chart Container -->
          <div
            class="flex justify-between items-center flex-col md:flex-row gap-2 md:gap-4 md:items-center w-full md:w-auto mb-4"
          >
            <h3 class="min-w-20 text-base md:text-lg font-semibold">
              支出分析
            </h3>
            <!-- 时间筛选和图表类型切换 -->
            <!-- 时间筛选 -->
            <div class="flex gap-2 items-center flex-wrap">
              <UiDatePicker
                v-model="expenseStartDay"
                placeholder="开始日期"
                class="text-sm md:text-base w-36 md:w-48"
                clearable
              />
              <span class="text-foreground/60">至</span>
              <UiDatePicker
                v-model="expenseEndDay"
                placeholder="结束日期"
                class="text-sm md:text-base w-36 md:w-48"
                clearable
                position="right"
              />
              <select
                :value="expenseMonth"
                aria-label="快速选择支出月份"
                class="text-sm md:text-base w-32 md:w-36 px-3 py-2 border border-border rounded-md shadow-sm bg-background text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                @change="
                  applyMonthFilter(
                    ($event.target as HTMLSelectElement).value,
                    'expense',
                  )
                "
              >
                <option value="">按月筛选</option>
                <option
                  v-for="month in monthOptions"
                  :key="month.value"
                  :value="month.value"
                >
                  {{ month.label }}
                </option>
              </select>
              <label
                v-if="expenseChartType === 'bar' && expenseMonth"
                class="flex items-center gap-2 text-sm text-foreground/70 whitespace-nowrap"
              >
                <UiToggleSwitch v-model="expenseCompare" />
                <span>和上月对比</span>
              </label>
            </div>
            <!-- 图表类型切换 -->
            <div class="flex bg-surface-muted rounded-lg p-1 border border-border">
              <button
                @click="expenseChartType = 'pie'"
                :class="[
                  'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                  expenseChartType === 'pie'
                    ? 'bg-primary-600 text-white'
                    : 'text-foreground/70 hover:text-foreground',
                ]"
              >
                饼图
              </button>
              <button
                @click="expenseChartType = 'bar'"
                :class="[
                  'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                  expenseChartType === 'bar'
                    ? 'bg-primary-600 text-white'
                    : 'text-foreground/70 hover:text-foreground',
                ]"
              >
                柱图
              </button>
            </div>
          </div>

          <!-- 饼图展示 -->
          <div
            v-if="expenseChartType === 'pie'"
            class="w-full flex flex-col md:flex-row justify-between md:space-x-4 space-y-4 md:space-y-0 rounded-md p-2"
          >
            <div class="w-full border-b md:border-b-0 md:border-r border-border">
              <ChartsCommonPie
                title="资金账户分析"
                width="100%"
                height="300px"
                groupBy="fundAccount"
                flowType="支出"
                seriesName="资金账户"
                :showLegend="true"
                queryField="accountId"
                :startDay="expenseStartDay || undefined"
                :endDay="expenseEndDay || undefined"
              />
            </div>
            <div class="w-full border-b md:border-b-0 md:border-r border-border">
              <ChartsCommonPie
                title="消费类型分析"
                width="100%"
                height="300px"
                groupBy="industryType"
                flowType="支出"
                seriesName="消费类型"
                :showLegend="true"
                queryField="industryType"
                :startDay="expenseStartDay || undefined"
                :endDay="expenseEndDay || undefined"
              />
            </div>
            <div class="w-full">
              <ChartsCommonPie
                title="消费归属分析"
                width="100%"
                height="300px"
                groupBy="attribution"
                flowType="支出"
                seriesName="消费归属"
                :showLegend="true"
                queryField="attribution"
                :startDay="expenseStartDay || undefined"
                :endDay="expenseEndDay || undefined"
              />
            </div>
          </div>
        </div>

        <!-- 柱图展示 -->
        <div
          v-if="expenseChartType === 'bar'"
          class="w-full flex flex-col md:flex-row justify-between md:space-x-4 space-y-4 md:space-y-0 rounded-md p-2"
        >
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonBar
              title="资金账户分析"
              width="100%"
              height="300px"
              groupBy="fundAccount"
              flowType="支出"
              seriesName="资金账户"
              :showLegend="true"
              queryField="accountId"
              :startDay="expenseStartDay || undefined"
              :endDay="expenseEndDay || undefined"
            />
          </div>
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonBar
              title="消费类型分析"
              width="100%"
              height="300px"
              groupBy="industryType"
              flowType="支出"
              seriesName="消费类型"
              :showLegend="true"
              queryField="industryType"
              :startDay="expenseStartDay || undefined"
              :endDay="expenseEndDay || undefined"
              :compare-start-day="expenseComparisonRange?.startDay"
              :compare-end-day="expenseComparisonRange?.endDay"
            />
          </div>
          <div class="w-full">
            <ChartsCommonBar
              title="消费归属分析"
              width="100%"
              height="300px"
              groupBy="attribution"
              flowType="支出"
              seriesName="消费归属"
              :showLegend="true"
              queryField="attribution"
              :startDay="expenseStartDay || undefined"
              :endDay="expenseEndDay || undefined"
            />
          </div>
        </div>
      </div>
      <div
        class="w-full bg-surface text-foreground rounded-lg shadow p-2 md:p-4 mb-4 border border-border"
      >
        <!-- Chart Container -->
        <div
          class="flex flex-col md:flex-row justify-between items-center gap-2 md:gap-4 md:items-center w-full md:w-auto mb-4"
        >
          <h3
            class="min-w-20 text-base md:text-lg font-semibold"
          >
            收入分析
          </h3>
          <!-- 时间筛选和图表类型切换 -->
          <!-- 时间筛选 -->
          <div class="flex gap-2 items-center flex-wrap">
            <UiDatePicker
              v-model="incomeStartDay"
              placeholder="开始日期"
              class="text-sm md:text-base w-36 md:w-48"
              clearable
            />
            <span class="text-foreground/60">至</span>
            <UiDatePicker
              v-model="incomeEndDay"
              placeholder="结束日期"
              class="text-sm md:text-base w-36 md:w-48"
              clearable
              position="right"
            />
            <select
              :value="incomeMonth"
              aria-label="快速选择收入月份"
              class="text-sm md:text-base w-32 md:w-36 px-3 py-2 border border-border rounded-md shadow-sm bg-background text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              @change="
                applyMonthFilter(
                  ($event.target as HTMLSelectElement).value,
                  'income',
                )
              "
            >
              <option value="">按月筛选</option>
              <option
                v-for="month in monthOptions"
                :key="month.value"
                :value="month.value"
              >
                {{ month.label }}
              </option>
            </select>
          </div>
          <!-- 图表类型切换 -->
          <div class="flex bg-surface-muted rounded-lg p-1 border border-border">
            <button
              @click="incomeChartType = 'pie'"
              :class="[
                'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                incomeChartType === 'pie'
                  ? 'bg-primary-600 text-white'
                  : 'text-foreground/70 hover:text-foreground',
              ]"
            >
              饼图
            </button>
            <button
              @click="incomeChartType = 'bar'"
              :class="[
                'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                incomeChartType === 'bar'
                  ? 'bg-primary-600 text-white'
                  : 'text-foreground/70 hover:text-foreground',
              ]"
            >
              柱图
            </button>
          </div>
        </div>
        <!-- 饼图展示 -->
        <div
          v-if="incomeChartType === 'pie'"
          class="w-full flex flex-col md:flex-row justify-between md:space-x-4 space-y-4 md:space-y-0 rounded-md p-2"
        >
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonPie
              title="资金账户分析"
              width="100%"
              height="300px"
              groupBy="fundAccount"
              flowType="收入"
              seriesName="资金账户"
              :showLegend="true"
              queryField="accountId"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonPie
              title="收入类型分析"
              width="100%"
              height="300px"
              groupBy="industryType"
              flowType="收入"
              seriesName="收入类型"
              :showLegend="true"
              queryField="industryType"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
          <div class="w-full">
            <ChartsCommonPie
              title="收入归属分析"
              width="100%"
              height="300px"
              groupBy="attribution"
              flowType="收入"
              seriesName="收入归属"
              :showLegend="true"
              queryField="attribution"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
        </div>

        <!-- 柱图展示 -->
        <div
          v-if="incomeChartType === 'bar'"
          class="w-full flex flex-col md:flex-row justify-between md:space-x-4 space-y-4 md:space-y-0 rounded-md p-2"
        >
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonBar
              title="资金账户分析"
              width="100%"
              height="300px"
              groupBy="fundAccount"
              flowType="收入"
              seriesName="资金账户"
              :showLegend="true"
              queryField="accountId"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
          <div class="w-full border-b md:border-b-0 md:border-r border-border">
            <ChartsCommonBar
              title="收入类型分析"
              width="100%"
              height="300px"
              groupBy="industryType"
              flowType="收入"
              seriesName="收入类型"
              :showLegend="true"
              queryField="industryType"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
          <div class="w-full">
            <ChartsCommonBar
              title="收入归属分析"
              width="100%"
              height="300px"
              groupBy="attribution"
              flowType="收入"
              seriesName="收入归属"
              :showLegend="true"
              queryField="attribution"
              :startDay="incomeStartDay || undefined"
              :endDay="incomeEndDay || undefined"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: "public",
  middleware: ["auth"],
});

import {
  computed,
  ref,
  watch,
  onMounted,
  onUnmounted,
  onBeforeUnmount,
  nextTick,
} from "vue";
import { formatDay } from "~/utils/common";
import DailyLineChart from "~/components/charts/DailyLineChart.vue";
import MonthBar from "~/components/charts/MonthBar.vue";

const windowWidth = ref(
  typeof window !== "undefined" ? window.innerWidth : 1200
);

// 图表类型切换状态
const expenseChartType = ref<"pie" | "bar">("pie");
const incomeChartType = ref<"pie" | "bar">("pie");

// 时间筛选状态
const expenseStartDay = ref<string | null>(null);
const expenseEndDay = ref<string | null>(null);
const incomeStartDay = ref<string | null>(null);
const incomeEndDay = ref<string | null>(null);

interface MonthOption {
  value: string;
  label: string;
  startDay: string;
  endDay: string;
}

// 当前年份内，从本月开始倒序排列
const monthOptions = computed<MonthOption[]>(() => {
  const now = new Date();
  const year = now.getFullYear();
  return Array.from({ length: now.getMonth() + 1 }, (_, index) => {
    const month = now.getMonth() + 1 - index;
    return {
      value: `${year}-${String(month).padStart(2, "0")}`,
      label: `${month}月`,
      startDay: formatDay(new Date(year, month - 1, 1)),
      endDay: formatDay(new Date(year, month, 0)),
    };
  });
});

const expenseMonth = computed(() => {
  if (!expenseStartDay.value || !expenseEndDay.value) return "";
  return (
    monthOptions.value.find(
      (month) =>
        month.startDay === expenseStartDay.value &&
        month.endDay === expenseEndDay.value,
    )?.value ?? ""
  );
});

const incomeMonth = computed(() => {
  if (!incomeStartDay.value || !incomeEndDay.value) return "";
  return (
    monthOptions.value.find(
      (month) =>
        month.startDay === incomeStartDay.value &&
        month.endDay === incomeEndDay.value,
    )?.value ?? ""
  );
});

const applyMonthFilter = (value: string, target: "expense" | "income") => {
  const option = monthOptions.value.find((month) => month.value === value);
  const startDay = target === "expense" ? expenseStartDay : incomeStartDay;
  const endDay = target === "expense" ? expenseEndDay : incomeEndDay;
  startDay.value = option?.startDay ?? null;
  endDay.value = option?.endDay ?? null;
};

const expenseCompare = ref(false);

// 仅在支出分析使用柱图且选中完整月份时启用对比
const expenseComparisonRange = computed(() => {
  if (
    !expenseCompare.value ||
    !expenseMonth.value ||
    expenseChartType.value !== "bar"
  ) {
    return null;
  }
  const [year, month] = expenseMonth.value.split("-").map(Number);
  return {
    // month 是 1-based，month - 2 即上一个月（0-based）
    startDay: formatDay(new Date(year, month - 2, 1)),
    endDay: formatDay(new Date(year, month - 1, 0)),
  };
});

watch([expenseMonth, expenseChartType], ([month, chartType]) => {
  if (!month || chartType !== "bar") {
    expenseCompare.value = false;
  }
});

// 窗口大小变化监听
const handleResize = () => {
  windowWidth.value = window.innerWidth;
};

const loading = ref(true);
onMounted(async () => {
  if (typeof window !== "undefined") {
    window.addEventListener("resize", handleResize);
  }
  // 等待DOM完全渲染
  await nextTick();
  loading.value = false;
});

onBeforeUnmount(() => {
  // 清理资源
  loading.value = true;
});

onUnmounted(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("resize", handleResize);
  }
});
</script>
