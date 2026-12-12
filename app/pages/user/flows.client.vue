<template>
  <div class="p-2 md:p-4 min-h-full space-y-2">
    <!-- 统计信息 -->
    <FlowsStatistics :statistics="flowPageRef" />

    <!-- 操作栏 -->
    <FlowsToolbar
      :selected-count="selectedFlows.length"
      @open-import-export="importDrawer = true"
      @auto-merge="toAutoMergeFlows"
      @auto-deduplication="toAutoDeduplicationFlows"
      @create-new="openCreateDialog"
      @delete-selected="deleteItems"
      @batch-change-type="toChangeTypeBatch"
      :quick-range-months="quickRangeMonths"
      @open-search="searchDrawer = true"
      @quick-range="applyQuickRange"
      @reset-query="resetQuery"
    />

    <!-- 流水表格 -->
    <FlowsTable
      :flows="flowPageRef.data || []"
      :selected-items="selectedFlows"
      :is-all-selected="isAllSelected"
      :current-page="flowQuery.pageNum || 1"
      :page-size="flowQuery.pageSize || 20"
      :total="flowPageRef.total || 0"
      :total-pages="totalPages"
      :page-numbers="pageNumbers"
      :loading="loading"
      @toggle-select-all="toggleSelectAll"
      @toggle-select-item="toggleSelectItem"
      @edit-item="editItem"
      @edit-invoice="editInvoice"
      @delete-item="deleteItem"
      @change-page="changePage"
      @change-page-size="changePageSize"
    />

    <!-- 筛选抽屉 -->
    <FlowsSearchDrawer
      :show="searchDrawer"
      :query="flowQuery"
      :name-list="nameList"
      :attribution-list="attributionList"
      @close="searchDrawer = false"
      @apply="handleSearchApply"
    />

    <!-- 导入导出抽屉 -->
    <FlowsImportDrawer
      :show="importDrawer"
      @close="importDrawer = false"
      @import-alipay="openCsvImport('alipay', () => (importDrawer = false))"
      @import-wechat="openCsvImport('wxpay', () => (importDrawer = false))"
      @import-jd="openCsvImport('jdFinance', () => (importDrawer = false))"
      @custom-import="showFlowCustomImport"
      @import-json="openJsonImport"
      @export-json="exportJson"
      @export-csv="exportCsv"
      @download-template="downloadCsvTemplate"
      @import-template="importCsvTemplate"
    />

    <!-- CSV流水导入对话框 -->
    <div
      v-if="showFlowExcelImportDialog"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface text-foreground rounded-lg shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col border border-border"
        @click.stop
      >
        <div
          class="px-4 py-3 border-b border-border flex justify-between items-center"
        >
          <h3 class="text-base md:text-lg font-semibold">CSV流水导入</h3>
          <button
            @click="closeCsvTableDialog"
            class="text-foreground/50 hover:text-foreground/80 hover:bg-surface-muted p-1 rounded transition-colors"
          >
            <svg
              class="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div class="flex-1 overflow-hidden p-4">
          <CsvFlowTable
            :items="csvFlows"
            :table-head="csvHeaders"
            :table-body="csvDatas"
            :success-callback="importSuccess"
            :import-source="fileType"
          />
        </div>
      </div>
    </div>

    <!-- 自定义导入对话框 -->
    <div
      v-if="showFlowCustomImportDialog"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface text-foreground rounded-lg shadow-xl w-full max-w-md flex flex-col border border-border"
        @click.stop
      >
        <FlowCustomImportDialog
          @success-callback="doQuery"
          @close="closeCustomImport"
        />
      </div>
    </div>

    <!-- JSON导入对话框 -->
    <FlowJsonImportDialog
      v-if="showFlowJsonImportDialog"
      :success-callback="doQuery"
    />

    <!-- 批量修改类型对话框 -->
    <div
      v-if="showBatchChangeDialog"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface text-foreground rounded-lg shadow-xl w-full max-w-md flex flex-col border border-border"
        @click.stop
      >
        <div
          class="px-4 py-3 border-b border-border flex justify-between items-center"
        >
          <h3 class="text-base md:text-lg font-semibold">批量修改类型</h3>
          <button
            @click="closeBatchChangeDialog"
            class="text-foreground/50 hover:text-foreground/80 hover:bg-surface-muted p-1 rounded transition-colors"
          >
            <svg
              class="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div class="p-4 space-y-4">
          <div class="space-y-2">
            <label class="block text-sm font-medium text-foreground/70">
              流水类型
            </label>
            <select
              v-model="batchChange.flowType"
              class="w-full px-3 py-2 text-sm border border-border rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
            >
              <option value="">不修改</option>
              <option value="支出">支出</option>
              <option value="收入">收入</option>
              <option value="不计收支">不计收支</option>
            </select>
          </div>

          <div class="space-y-2">
            <label class="block text-sm font-medium text-foreground/70">
              支出/收入类型
            </label>
            <input
              v-model="batchChange.industryType"
              type="text"
              placeholder="不修改"
              class="w-full px-3 py-2 text-sm border border-border rounded bg-background text-foreground placeholder-foreground/40 focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
            />
          </div>

          <div class="space-y-2">
            <label class="block text-sm font-medium text-foreground/70">
              资金账户
            </label>
            <select
              v-model="batchChange.accountId"
              class="w-full px-3 py-2 text-sm border border-border rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
            >
              <option value="">不修改</option>
              <option value="unassigned">不关联账户</option>
              <option
                v-for="acc in fundAccounts"
                :key="acc.id"
                :value="String(acc.id)"
              >
                {{ acc.name }}
              </option>
            </select>
          </div>

          <div class="space-y-2">
            <label class="block text-sm font-medium text-foreground/70">
              流水归属
            </label>
            <input
              v-model="batchChange.attribution"
              type="text"
              placeholder="不修改"
              class="w-full px-3 py-2 text-sm border border-border rounded bg-background text-foreground placeholder-foreground/40 focus:outline-none focus:ring-1 focus:ring-primary-500 focus:border-primary-500"
            />
          </div>
        </div>

        <div class="px-4 py-3 border-t border-border bg-surface-muted">
          <div class="flex gap-2">
            <button
              @click="closeBatchChangeDialog"
              class="flex-1 px-4 py-2 bg-surface hover:bg-surface-muted text-foreground/80 rounded text-sm font-medium transition-colors border border-border"
            >
              取消
            </button>
            <button
              @click="confirmBatchChange"
              class="flex-1 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded text-sm font-medium transition-colors"
            >
              确认修改
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 隐藏的文件输入 -->
    <input
      ref="csvFileInput"
      type="file"
      accept=".csv,.xlsx"
      style="display: none"
      @change="readCsvInfo"
    />

    <!-- 自助平账对话框 -->
    <FlowAutoMergeDialog />

    <!-- 自助去重对话框 -->
    <FlowAutoDeduplicationDialog />

    <!-- 编辑对话框 -->
    <FlowEditDialog
      v-if="showFlowEditDialog"
      :title="dialogFormTitle"
      :flow="selectedFlow"
      :success-callback="doQuery"
    />

    <FlowEditInvoiceDialog
      v-if="showFlowEditInvoiceDialog"
      :item="selectedFlow"
      :success-callback="doQuery"
    />
  </div>
</template>

<script setup lang="ts">
import {
  exportJson as exportJsonFile,
  exportCsv as exportCsvFile,
} from "~/utils/fileUtils";
import type { Page } from "~/utils/model";
import { Alert } from "~/utils/alert";
import { Confirm } from "~/utils/confirm";
import FlowsToolbar from "@/components/flows/FlowsToolbar.vue";
import FlowsStatistics from "@/components/flows/FlowsStatistics.vue";
import FlowsTable from "@/components/flows/FlowsTable.vue";
import FlowsSearchDrawer from "@/components/flows/FlowsSearchDrawer.vue";
import FlowsImportDrawer from "@/components/flows/FlowsImportDrawer.vue";
import FlowAutoMergeDialog from "~/components/dialog/FlowAutoMergeDialog.vue";
import FlowAutoDeduplicationDialog from "~/components/dialog/FlowAutoDeduplicationDialog.vue";
import FlowEditDialog from "~/components/dialog/FlowEditDialog.vue";
import FlowEditInvoiceDialog from "~/components/dialog/FlowEditInvoiceDialog.vue";
import {
  showAutoMergeFlowsDialog,
  showAutoDeduplicationFlowsDialog,
  showFlowEditDialog,
  showFlowEditInvoiceDialog,
  showFlowJsonImportDialog,
} from "~/utils/flag";
import CsvFlowTable from "@/components/datas/CsvFlowTable.vue";
import FlowCustomImportDialog from "@/components/dialog/FlowCustomImport.vue";
import FlowJsonImportDialog from "@/components/dialog/FlowJsonImportDialog.vue";

definePageMeta({
  layout: "public",
  middleware: ["auth"],
});

// 数据定义
const flowPageRef = ref<any>({
  data: [],
  total: 0,
  totalIn: 0,
  totalOut: 0,
  notInOut: 0,
});
const selectedFlows = ref<any[]>([]);
const searchDrawer = ref(false);
const importDrawer = ref(false);
const showFlowCustomImportDialog = ref(false);
const showBatchChangeDialog = ref(false);
const loading = ref(false);

// 编辑相关
const selectedFlow = ref<Flow | any>({});
const dialogFormTitle = ref("新增流水");
const formTitle = ["新增流水", "修改流水"];

// CSV 导入：统一由 useCsvFlowImport 处理解析、校验与预览
const {
  csvFileInput,
  csvFlows,
  csvHeaders,
  csvDatas,
  fileType,
  showFlowExcelImportDialog,
  openCsvImport,
  readCsvInfo,
  importSuccess,
  closeCsvTableDialog,
} = useCsvFlowImport({ onImportSuccess: () => doQuery() });

const quickRangeMonths = ref(0);

const flowQuery = ref<any>({
  pageNum: 1,
  pageSize: 20,
  startDay: "",
  endDay: "",
  attribution: "",
  name: "",
  description: "",
  flowType: "",
  industryType: "",
  minMoney: undefined,
  maxMoney: undefined,
});

/** 按本地日期回退月份；目标月份没有该日时取当月最后一天 */
const shiftMonths = (base: Date, months: number): Date => {
  const targetMonth = base.getMonth() - months;
  const lastDay = new Date(base.getFullYear(), targetMonth + 1, 0).getDate();
  return new Date(
    base.getFullYear(),
    targetMonth,
    Math.min(base.getDate(), lastDay),
  );
};

const applyQuickRange = (months: number) => {
  const end = new Date();
  const start = shiftMonths(end, months);
  flowQuery.value.startDay = formatDay(start);
  flowQuery.value.endDay = formatDay(end);
  flowQuery.value.pageNum = 1;
  quickRangeMonths.value = months;
  doQuery();
};

const batchChange = ref<any>({
  flowType: "",
  industryType: "",
  accountId: "",
  attribution: "",
});

const fundAccounts = ref<{ id: number; name: string }[]>([]);
const loadFundAccounts = async () => {
  try {
    const res = await doApi.post<any[]>("api/entry/account/all", { status: 1 });
    fundAccounts.value = Array.isArray(res) ? res : [];
  } catch (e) {
    console.error(e);
  }
};

// 获取数据列表
const nameList = ref<string[]>([]);
const getNames = async () => {
  try {
    const res = await doApi.post<string[]>("api/entry/flow/getNames", {});
    nameList.value = res;
  } catch (error) {
    console.error("获取名称列表失败:", error);
  }
};

const attributionList = ref<string[]>([]);
const getAttributions = async () => {
  try {
    const res = await doApi.post<string[]>(
      "api/entry/flow/getAttributions",
      {},
    );
    attributionList.value = res;
  } catch (error) {
    console.error("获取归属列表失败:", error);
  }
};

// 执行分页数据查询
const doQuery = () => {
  // 清空选中状态
  selectedFlows.value = [];
  loading.value = true;
  searchDrawer.value = false;
  doApi
    .post<Page<Flow>>("api/entry/flow/page", {
      ...flowQuery.value,
    })
    .then((res) => {
      if (res) {
        flowPageRef.value = res;
      }
    })
    .catch((error) => {
      console.error("查询流水失败:", error);
      Alert.error("查询流水失败");
    })
    .finally(() => {
      loading.value = false;
    });
};

// 计算属性
const isAllSelected = computed(() => {
  const flows = flowPageRef.value?.data || [];
  return flows.length > 0 && selectedFlows.value.length === flows.length;
});

const totalPages = computed(() =>
  Math.ceil((flowPageRef.value?.total || 0) / (flowQuery.value.pageSize || 20)),
);

const pageNumbers = computed(() => {
  const total = totalPages.value;
  const current = flowQuery.value.pageNum || 1;
  const delta = 2;
  const range = [];

  for (
    let i = Math.max(2, current - delta);
    i <= Math.min(total - 1, current + delta);
    i++
  ) {
    range.push(i);
  }

  if (current - delta > 2) {
    range.unshift("...");
  }
  if (current + delta < total - 1) {
    range.push("...");
  }

  range.unshift(1);
  if (total > 1) {
    range.push(total);
  }

  return range;
});

// 方法定义
const toggleSelectAll = () => {
  const flows = flowPageRef.value?.data || [];
  if (isAllSelected.value) {
    selectedFlows.value = [];
  } else {
    selectedFlows.value = flows.map((item: any) => item.id);
  }
};

const toggleSelectItem = (id: string | number) => {
  const index = selectedFlows.value.indexOf(id);
  if (index > -1) {
    selectedFlows.value.splice(index, 1);
  } else {
    selectedFlows.value.push(id);
  }
};

const changePageSize = (size: string) => {
  flowQuery.value.pageSize = Number(size);
  flowQuery.value.pageNum = 1;
  doQuery();
};

const changePage = (page: number | string) => {
  if (typeof page === "number") {
    flowQuery.value.pageNum = page;
    doQuery();
  }
};

const handleSearchApply = (query: any) => {
  // 以空筛选为基底再应用抽屉条件，确保抽屉内“重置后应用”能清掉旧条件
  flowQuery.value = {
    ...flowQuery.value,
    pageNum: 1,
    startDay: "",
    endDay: "",
    attribution: "",
    name: "",
    description: "",
    flowType: "",
    industryType: "",
    minMoney: undefined,
    maxMoney: undefined,
    accountId: undefined,
    accountUnassigned: false,
    ...query,
  };
  quickRangeMonths.value = 0;
  doQuery();
};

const resetQuery = () => {
  quickRangeMonths.value = 0;
  flowQuery.value = {
    pageNum: 1,
    pageSize: 20,
    startDay: "",
    endDay: "",
    attribution: "",
    name: "",
    description: "",
    flowType: "",
    industryType: "",
    minMoney: undefined,
    maxMoney: undefined,
  };
  selectedFlows.value = [];
  doQuery();
};

// 操作方法
const toAutoMergeFlows = () => {
  showAutoMergeFlowsDialog.value = true;
};

const toAutoDeduplicationFlows = () => {
  showAutoDeduplicationFlowsDialog.value = true;
};

const openCreateDialog = () => {
  dialogFormTitle.value = formTitle[0] || "";
  showFlowEditDialog.value = true;
  selectedFlow.value = {};
};

const deleteItems = () => {
  if (selectedFlows.value.length <= 0) {
    Alert.error("请至少选择一条要删除的流水");
    return;
  }
  Confirm.open({
    title: "删除确认",
    content: `确定删除流水 【${selectedFlows.value.length} 条】吗?`,
    confirm: () => {
      doApi
        .post("api/entry/flow/dels", {
          ids: selectedFlows.value,
        })
        .then(() => {
          Alert.success("删除成功");
          selectedFlows.value = [];
          doQuery();
        })
        .catch(() => {
          Alert.error("删除失败");
        });
    },
  });
};

const toChangeTypeBatch = () => {
  if (selectedFlows.value.length <= 0) {
    Alert.error("请至少选择一条要修改的流水");
    return;
  }
  showBatchChangeDialog.value = true;
};

// 编辑单个流水
const editItem = (item: any) => {
  dialogFormTitle.value = formTitle[1] || "";
  selectedFlow.value = item;
  showFlowEditDialog.value = true;
};

// 删除单个流水
const deleteItem = (item: any) => {
  if (!item.id) {
    Alert.error("请选择要删除的数据");
    return;
  }
  Confirm.open({
    title: "删除确认",
    content: `确定删除流水 【${item.name}:${item.money}】吗?`,
    confirm: () => {
      doApi
        .post("api/entry/flow/del", {
          id: item.id,
        })
        .then(() => {
          Alert.success("删除成功");
          doQuery();
        })
        .catch(() => {
          Alert.error("删除失败");
        });
    },
  });
};

// 批量修改对话框
const closeBatchChangeDialog = () => {
  showBatchChangeDialog.value = false;
  batchChange.value = {
    flowType: "",
    industryType: "",
    accountId: "",
    attribution: "",
  };
};

const confirmBatchChange = () => {
  let changeInfo = "";
  if (batchChange.value.flowType) {
    changeInfo += `  流水类型改为: "${batchChange.value.flowType}"\n`;
  }
  if (batchChange.value.industryType) {
    changeInfo += `  支出类型/收入类型改为: "${batchChange.value.industryType}"\n`;
  }
  if (batchChange.value.accountId === "unassigned") {
    changeInfo += `  资金账户改为: 不关联\n`;
  } else if (batchChange.value.accountId) {
    const acc = fundAccounts.value.find(
      (a) => String(a.id) === String(batchChange.value.accountId),
    );
    changeInfo += `  资金账户改为: "${acc?.name ?? batchChange.value.accountId}"\n`;
  }
  if (batchChange.value.attribution) {
    changeInfo += `  流水归属改为: "${batchChange.value.attribution}"`;
  }
  if (!changeInfo) {
    Alert.error("未发现任何变更信息");
    return;
  }
  Confirm.open({
    title: "修改确认",
    content: `确定对【${selectedFlows.value.length}】条流水进行如下修改吗? \n${changeInfo}`,
    confirm: () => {
      const payload: Record<string, unknown> = {
        ids: selectedFlows.value,
        flowType: batchChange.value.flowType || undefined,
        industryType: batchChange.value.industryType || undefined,
        attribution: batchChange.value.attribution || undefined,
      };
      if (batchChange.value.accountId === "unassigned") {
        payload.accountId = null;
      } else if (batchChange.value.accountId) {
        payload.accountId = Number(batchChange.value.accountId);
      }
      doApi
        .post("api/entry/flow/updates", payload)
        .then(() => {
          Alert.success("修改成功");
          closeBatchChangeDialog();
          doQuery();
        })
        .catch(() => {
          Alert.error("修改失败");
        });
    },
  });
};

const closeCustomImport = () => {
  showFlowCustomImportDialog.value = false;
};

// CSV导入对话框
const showFlowCustomImport = () => {
  showFlowCustomImportDialog.value = true;
  importDrawer.value = false;
};

const openJsonImport = () => {
  showFlowJsonImportDialog.value = true;
  importDrawer.value = false;
};

const exportJson = () => {
  doApi
    .post("api/entry/flow/list", {
      ...flowQuery.value,
    })
    .then((data) => {
      const fileName = "流水-" + new Date().getTime() + ".json";
      exportJsonFile(fileName, JSON.stringify(data));
      Alert.success("导出成功");
    })
    .catch(() => {
      Alert.error("数据获取出错，无法导出！");
    });
};

const exportCsv = () => {
  doApi
    .post<any[]>("api/entry/flow/list", {
      ...flowQuery.value,
    })
    .then((data) => {
      const fileName = "流水-" + new Date().getTime() + ".csv";
      exportCsvFile(fileName, data);
      Alert.success("导出成功");
    })
    .catch(() => {
      Alert.error("数据获取出错，无法导出！");
    });
};

const downloadCsvTemplate = () => {
  const fileName = "记米粒模板.csv";
  const url = "/csvtemplate.csv";
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
};

const importCsvTemplate = () => {
  openCsvImport("template", () => (importDrawer.value = false));
};

// 编辑单个流水
const editInvoice = (item: any) => {
  selectedFlow.value = item;
  showFlowEditInvoiceDialog.value = true;
};

const closeInvoiceDialog = () => {
  selectedFlow.value = undefined;
};

// 初始化数据
onMounted(() => {
  getNames();
  getAttributions();
  loadFundAccounts();
  doQuery();
});
</script>
