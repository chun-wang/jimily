<template>
  <div class="p-2 md:p-4 bg-surface-muted min-h-full">
    <!-- 操作栏 -->
    <div
      class="bg-surface rounded-lg shadow-sm border border-border p-2 mb-2 md:mb-4"
    >
      <div class="flex flex-col sm:flex-row gap-2 justify-between">
        <div class="flex flex-wrap gap-2">
          <button
            @click="openCreateDialog()"
            class="px-3 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors duration-200 flex items-center gap-2 text-sm font-medium whitespace-nowrap"
          >
            <svg
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 4v16m8-8H4"
              />
            </svg>
            新增类型
          </button>

          <button
            @click="openTypeAiDialog"
            class="px-3 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors duration-200 flex items-center gap-2 text-sm font-medium whitespace-nowrap"
          >
            <svg
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"
              />
            </svg>
            AI 类别识别
            <span
              class="px-1.5 py-0.5 rounded-full text-[10px] font-medium"
              :class="
                typeAiSetting.enabled
                  ? 'bg-white/25 text-white'
                  : 'bg-black/20 text-white/90'
              "
            >
              {{ typeAiSetting.enabled ? "已开启" : "已关闭" }}
            </span>
          </button>

          <button
            @click="hisFlowTypeConvert()"
            class="px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors duration-200 flex items-center gap-2 text-sm font-medium whitespace-nowrap"
          >
            <svg
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            历史数据重算
          </button>

        </div>

        <div class="w-full sm:w-64">
          <input
            v-model="keyword"
            type="text"
            placeholder="搜索类型名称或规则..."
            class="w-full px-3 py-2 border border-border rounded-lg bg-surface text-foreground placeholder-muted focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-colors"
          />
        </div>
      </div>
    </div>

    <!-- 未归类流水分类 -->
    <div
      v-if="!loading && unclassified.length > 0"
      class="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/50 rounded-lg p-3 mb-2 md:mb-4"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-sm font-medium text-amber-800 dark:text-amber-300">
            未归类分类（{{ unclassified.length }}）
          </p>
          <p class="text-xs text-amber-700/80 dark:text-amber-400/80 mt-1">
            这些分类只存在于历史流水中，导入或历史重算时会自动补入类型表；也可以点击立即新增。
          </p>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 mt-3">
        <button
          v-for="item in unclassified"
          :key="item.name"
          type="button"
          class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-surface border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40"
          @click="openCreateDialog(item.name)"
        >
          {{ item.name }}
          <span class="opacity-70">{{ item.flowCount }} 条</span>
        </button>
      </div>
    </div>

    <!-- 类型列表 -->
    <div
      class="bg-surface shadow-sm border border-border overflow-hidden rounded-lg"
    >
      <div v-if="loading" class="flex justify-center items-center py-12">
        <div
          class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"
        ></div>
        <span class="ml-2 text-muted">加载中...</span>
      </div>

      <div v-else-if="filteredTypes.length === 0" class="text-center py-12">
        <h3 class="text-lg font-medium text-foreground mb-2">暂无类型</h3>
        <p class="text-muted">点击「新增类型」创建第一个类型</p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-sm">
          <thead class="bg-surface-muted text-muted">
            <tr>
              <th class="text-left font-medium px-4 py-3">类型名称</th>
              <th class="text-left font-medium px-4 py-3">范围</th>
              <th class="text-left font-medium px-4 py-3">流水数</th>
              <th class="text-left font-medium px-4 py-3">关联规则</th>
              <th class="text-right font-medium px-4 py-3">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <tr v-for="row in filteredTypes" :key="row.id">
              <td class="px-4 py-3">
                <div class="flex items-center gap-2">
                  <span class="font-medium text-foreground">{{ row.name }}</span>
                  <span
                    v-if="row.isSystem"
                    class="px-1.5 py-0.5 rounded text-[10px] bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300"
                  >
                    系统
                  </span>
                </div>
              </td>
              <td class="px-4 py-3 text-muted">
                {{ row.flowType || "通用" }}
              </td>
              <td class="px-4 py-3 text-muted">{{ row.flowCount }}</td>
              <td class="px-4 py-3">
                <button
                  type="button"
                  class="text-left text-primary-600 hover:text-primary-500 dark:text-primary-400"
                  @click="openRulesDialog(row)"
                >
                  字符串 {{ row.textPatterns.length }} 个 / CSV {{ row.csvSources.length }} 个
                </button>
              </td>
              <td class="px-4 py-3">
                <div class="flex justify-end gap-2 whitespace-nowrap">
                  <button
                    type="button"
                    class="px-2 py-1 rounded border border-border text-foreground hover:bg-surface-muted"
                    @click="openEditDialog(row)"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    class="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20 disabled:opacity-40 disabled:cursor-not-allowed"
                    :disabled="row.isSystem"
                    :title="row.isSystem ? '系统预置类型不允许删除' : '删除类型'"
                    @click="openDeleteDialog(row)"
                  >
                    删除
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 新增/编辑类型 -->
    <div
      v-if="typeFormDialog.visible"
      class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface rounded-lg shadow-xl w-full max-w-md"
        @click.stop
      >
        <div class="px-6 py-4 border-b border-border">
          <h3 class="text-lg font-semibold text-foreground">
            {{ typeFormDialog.mode === "create" ? "新增类型" : "编辑类型" }}
          </h3>
          <p class="text-sm text-muted mt-1">
            类型改名会同步修改关联流水的分类；系统预置类型不允许改名。
          </p>
        </div>

        <div class="px-6 py-4 space-y-4">
          <div>
            <label class="block text-sm font-medium text-foreground mb-2"
              >类型名称</label
            >
            <input
              v-model="typeFormDialog.name"
              type="text"
              maxlength="50"
              :disabled="
                typeFormDialog.mode === 'edit' && typeFormDialog.isSystem
              "
              class="w-full px-3 py-2 border border-border rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 disabled:bg-surface-muted disabled:text-muted"
              placeholder="请输入类型名称"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-foreground mb-2"
              >适用范围</label
            >
            <select
              v-model="typeFormDialog.flowType"
              class="w-full px-3 py-2 border border-border rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            >
              <option value="">通用</option>
              <option value="支出">支出</option>
              <option value="收入">收入</option>
            </select>
          </div>
        </div>

        <div class="px-6 py-4 border-t border-border flex justify-end gap-3">
          <button
            type="button"
            class="px-4 py-2 bg-secondary-300 hover:bg-secondary-400 text-foreground rounded-lg transition-colors duration-200 font-medium"
            @click="typeFormDialog.visible = false"
          >
            取消
          </button>
          <button
            type="button"
            :disabled="typeFormSaving"
            class="px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors duration-200 font-medium disabled:opacity-60"
            @click="saveTypeForm"
          >
            {{ typeFormSaving ? "保存中..." : "保存" }}
          </button>
        </div>
      </div>
    </div>

    <!-- 关联规则 -->
    <div
      v-if="rulesDialog.visible"
      class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col"
        @click.stop
      >
        <div class="px-6 py-4 border-b border-border">
          <h3 class="text-lg font-semibold text-foreground">
            关联规则 · {{ rulesDialog.name }}
          </h3>
          <p class="text-sm text-muted mt-1">
            每行一个值。字符串规则匹配流水名称/备注，CSV 映射匹配导入文件中的原始交易分类；同一个值只能属于一个类型。
          </p>
        </div>

        <div class="px-6 py-4 space-y-5 overflow-y-auto">
          <div>
            <label class="block text-sm font-medium text-foreground mb-2">
              字符串匹配规则
            </label>
            <textarea
              v-model="rulesDialog.text"
              rows="7"
              class="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-sm leading-6 resize-y"
              placeholder="例如：星巴克&#10;瑞幸咖啡"
            ></textarea>
          </div>

          <div>
            <label class="block text-sm font-medium text-foreground mb-2">
              CSV / 第三方原始分类
            </label>
            <textarea
              v-model="rulesDialog.csv"
              rows="7"
              class="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 text-sm leading-6 resize-y"
              placeholder="例如：食品酒饮&#10;餐饮美食"
            ></textarea>
          </div>
        </div>

        <div class="px-6 py-4 border-t border-border flex justify-end gap-3 shrink-0">
          <button
            type="button"
            class="px-4 py-2 bg-secondary-300 hover:bg-secondary-400 text-foreground rounded-lg transition-colors duration-200 font-medium"
            @click="rulesDialog.visible = false"
          >
            取消
          </button>
          <button
            type="button"
            :disabled="rulesSaving"
            class="px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors duration-200 font-medium disabled:opacity-60"
            @click="saveRules"
          >
            {{ rulesSaving ? "保存中..." : "保存规则" }}
          </button>
        </div>
      </div>
    </div>

    <!-- 删除类型 -->
    <div
      v-if="deleteDialog.visible"
      class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface rounded-lg shadow-xl w-full max-w-md"
        @click.stop
      >
        <div class="px-6 py-4 border-b border-border">
          <h3 class="text-lg font-semibold text-foreground">删除类型</h3>
          <p class="text-sm text-muted mt-1">
            确定删除「{{ deleteDialog.name }}」？系统预置类型不允许删除。
          </p>
        </div>

        <div class="px-6 py-4 space-y-4">
          <p v-if="deleteDialog.flowCount > 0" class="text-sm text-amber-700 dark:text-amber-300">
            该类型仍被 {{ deleteDialog.flowCount }} 条流水使用，请选择迁移目标：
          </p>
          <select
            v-if="deleteDialog.flowCount > 0"
            v-model="deleteDialog.reassignToTypeId"
            class="w-full px-3 py-2 border border-border rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
          >
            <option :value="null">请选择目标类型</option>
            <option
              v-for="item in deleteTargetOptions"
              :key="item.id"
              :value="item.id"
            >
              {{ item.name }}
            </option>
          </select>
          <p v-else class="text-sm text-muted">
            该类型没有关联流水，删除后其规则也会一并删除。
          </p>
        </div>

        <div class="px-6 py-4 border-t border-border flex justify-end gap-3">
          <button
            type="button"
            class="px-4 py-2 bg-secondary-300 hover:bg-secondary-400 text-foreground rounded-lg transition-colors duration-200 font-medium"
            @click="deleteDialog.visible = false"
          >
            取消
          </button>
          <button
            type="button"
            :disabled="deleteSaving"
            class="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors duration-200 font-medium disabled:opacity-60"
            @click="confirmDelete"
          >
            {{ deleteSaving ? "删除中..." : "确认删除" }}
          </button>
        </div>
      </div>
    </div>

    <!-- AI 类别识别设置 -->
    <div
      v-if="typeAiDialogVisible"
      class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
    >
      <div
        class="bg-surface rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col"
        @click.stop
      >
        <div class="px-6 py-4 border-b border-border">
          <h3 class="text-lg font-semibold text-foreground">AI 类别识别</h3>
          <p class="text-sm text-muted mt-1">
            复用「AI 服务管理」中已启用的服务商；名称/备注规则未命中时，支出流水按优先级调用 AI。
          </p>
        </div>

        <div class="px-6 py-4 space-y-5 overflow-y-auto">
          <div
            class="flex items-start justify-between gap-4 p-4 rounded-lg border border-border bg-surface-muted"
          >
            <div>
              <p class="text-sm font-medium text-foreground">
                导入 / 重算时调用 AI 识别类型
              </p>
              <p class="text-xs text-muted mt-1 leading-5">
                开启后，CSV 导入和「历史数据重算」中名称/备注规则未命中的支出流水会调用模型识别。默认关闭；关闭时继续按类型规则处理。
              </p>
            </div>
            <UiToggleSwitch
              v-model="typeAiForm.enabled"
              :disabled="typeAiSaving"
            />
          </div>

          <div>
            <div class="flex items-center justify-between gap-2 mb-2">
              <label class="block text-sm font-medium text-foreground">
                类别识别提示词
              </label>
              <button
                type="button"
                class="text-xs text-primary-600 hover:text-primary-500 dark:text-primary-400"
                :disabled="typeAiSaving"
                @click="typeAiForm.prompt = typeAiDefaultPrompt"
              >
                恢复默认提示词
              </button>
            </div>
            <textarea
              v-model="typeAiForm.prompt"
              rows="10"
              :disabled="typeAiSaving"
              class="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder-foreground/40 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-colors text-sm leading-6 resize-y min-h-[220px] disabled:opacity-70"
              placeholder="请输入类别识别提示词"
            ></textarea>
            <p class="text-xs text-muted mt-2 leading-5">
              模型只允许输出这些消费类型：购物消费、交通出行、服饰美容、休闲娱乐、充值缴费、餐饮美食、生活日用、母婴亲子、转账、文体教育、还款、医疗保健、旅游酒店。AI 结果会补入类型表。
            </p>
          </div>
        </div>

        <div
          class="px-6 py-4 border-t border-border flex justify-end gap-3 shrink-0"
        >
          <button
            type="button"
            :disabled="typeAiSaving"
            class="px-4 py-2 bg-secondary-300 hover:bg-secondary-400 text-foreground rounded-lg transition-colors duration-200 font-medium disabled:opacity-60"
            @click="typeAiDialogVisible = false"
          >
            取消
          </button>
          <button
            type="button"
            :disabled="typeAiSaving"
            class="px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-colors duration-200 font-medium disabled:opacity-60"
            @click="saveTypeAiSetting"
          >
            {{ typeAiSaving ? "保存中..." : "保存设置" }}
          </button>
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
  getTypeAISetting,
  updateTypeAISetting,
  type TypeAISetting,
} from "~/utils/apis";

interface UserTypeRow {
  id: number;
  name: string;
  flowType: string | null;
  isSystem: boolean;
  flowCount: number;
  csvSources: string[];
  textPatterns: string[];
}

interface TypeListResult {
  types: UserTypeRow[];
  unclassified: Array<{ name: string; flowCount: number }>;
}

const loading = ref(true);
const keyword = ref("");
const types = ref<UserTypeRow[]>([]);
const unclassified = ref<Array<{ name: string; flowCount: number }>>([]);

const filteredTypes = computed(() => {
  const query = keyword.value.trim().toLocaleLowerCase();
  if (!query) return types.value;
  return types.value.filter(
    (row) =>
      row.name.toLocaleLowerCase().includes(query) ||
      row.csvSources.some((item) => item.toLocaleLowerCase().includes(query)) ||
      row.textPatterns.some((item) => item.toLocaleLowerCase().includes(query)),
  );
});

const typeFormSaving = ref(false);
const typeFormDialog = ref({
  visible: false,
  mode: "create" as "create" | "edit",
  id: 0,
  name: "",
  flowType: "",
  isSystem: false,
});

const rulesSaving = ref(false);
const rulesDialog = ref({
  visible: false,
  typeId: 0,
  name: "",
  text: "",
  csv: "",
});

const deleteSaving = ref(false);
const deleteDialog = ref({
  visible: false,
  id: 0,
  name: "",
  flowCount: 0,
  reassignToTypeId: null as number | null,
});
const deleteTargetOptions = computed(() =>
  types.value.filter((row) => row.id !== deleteDialog.value.id),
);

// AI 类别识别设置
const typeAiDialogVisible = ref(false);
const typeAiSaving = ref(false);
const typeAiLoaded = ref(false);
const typeAiSetting = ref<TypeAISetting>({ enabled: false, prompt: "" });
const typeAiDefaultPrompt = ref("");
const typeAiForm = ref({ enabled: false, prompt: "" });

const ensureTypeAiSetting = async (): Promise<boolean> => {
  if (typeAiLoaded.value) return true;
  try {
    const res = await getTypeAISetting();
    typeAiSetting.value = {
      enabled: Boolean(res?.enabled),
      prompt: res?.prompt || res?.defaultPrompt || "",
    };
    typeAiDefaultPrompt.value = res?.defaultPrompt || res?.prompt || "";
    typeAiLoaded.value = true;
    return true;
  } catch (err) {
    console.error("加载 AI 类别识别设置失败:", err);
    return false;
  }
};

const openTypeAiDialog = async () => {
  const loaded = await ensureTypeAiSetting();
  if (!loaded) {
    Alert.error("AI 类别识别设置加载失败，请稍后重试");
    return;
  }
  typeAiForm.value = {
    enabled: typeAiSetting.value.enabled,
    prompt: typeAiSetting.value.prompt,
  };
  typeAiDialogVisible.value = true;
};

const saveTypeAiSetting = async () => {
  const prompt = typeAiForm.value.prompt.trim();
  if (!prompt) {
    Alert.error("类别识别提示词不能为空");
    return;
  }

  typeAiSaving.value = true;
  try {
    const res = await updateTypeAISetting({
      enabled: typeAiForm.value.enabled,
      prompt,
    });
    typeAiSetting.value = {
      enabled: Boolean(res?.enabled),
      prompt: res?.prompt || prompt,
    };
    typeAiDialogVisible.value = false;
    Alert.success("AI 类别识别设置已保存");
  } catch (err) {
    console.error("保存 AI 类别识别设置失败:", err);
    Alert.error("保存失败，请稍后重试");
  } finally {
    typeAiSaving.value = false;
  }
};

const loadTypes = async () => {
  loading.value = true;
  try {
    const res = await doApi.post<TypeListResult>("api/entry/flow/type/list", {});
    types.value = Array.isArray(res?.types) ? res.types : [];
    unclassified.value = Array.isArray(res?.unclassified)
      ? res.unclassified
      : [];
  } catch (err) {
    console.error("加载类型列表失败:", err);
    Alert.error("类型列表加载失败");
  } finally {
    loading.value = false;
  }
};

const openCreateDialog = (name = "") => {
  typeFormDialog.value = {
    visible: true,
    mode: "create",
    id: 0,
    name,
    flowType: "",
    isSystem: false,
  };
};

const openEditDialog = (row: UserTypeRow) => {
  typeFormDialog.value = {
    visible: true,
    mode: "edit",
    id: row.id,
    name: row.name,
    flowType: row.flowType || "",
    isSystem: row.isSystem,
  };
};

const normalizeTypeNameForCompare = (value: string) =>
  value.normalize("NFKC").replace(/\s+/g, " ").trim();

const mergeTypeInto = async (source: UserTypeRow, target: UserTypeRow) => {
  typeFormSaving.value = true;
  try {
    await doApi.post("api/entry/flow/type/delete", {
      id: source.id,
      reassignToTypeId: target.id,
    });
    typeFormDialog.value.visible = false;
    Alert.success(`已将「${source.name}」合并到「${target.name}」`);
    await loadTypes();
  } catch (err) {
    console.error("合并类型失败:", err);
  } finally {
    typeFormSaving.value = false;
  }
};

const saveTypeForm = async () => {
  const name = typeFormDialog.value.name.trim();
  if (!name) {
    Alert.error("类型名称不能为空");
    return;
  }

  if (typeFormDialog.value.mode === "edit") {
    const compareName = normalizeTypeNameForCompare(name);
    const target = types.value.find(
      (row) =>
        row.id !== typeFormDialog.value.id &&
        normalizeTypeNameForCompare(row.name) === compareName,
    );
    const source = types.value.find(
      (row) => row.id === typeFormDialog.value.id,
    );

    if (target && source) {
      Confirm.open({
        title: "类型名称重复",
        content:
          `已存在类型「${target.name}」。是否将「${source.name}」的 ` +
          `${source.flowCount} 条流水合并到「${target.name}」，并删除「${source.name}」？` +
          "当前类型及其关联规则会被删除，流水会改用目标类型。",
        confirmText: "合并",
        cancelText: "取消",
        confirm: () => {
          void mergeTypeInto(source, target);
        },
        cancel: () => {
          Alert.info("已取消合并");
        },
      });
      return;
    }
  }

  typeFormSaving.value = true;
  try {
    if (typeFormDialog.value.mode === "create") {
      await doApi.post("api/entry/flow/type/add", {
        name,
        flowType: typeFormDialog.value.flowType || null,
      });
      Alert.success("类型已新增");
    } else {
      await doApi.post("api/entry/flow/type/update", {
        id: typeFormDialog.value.id,
        name,
        flowType: typeFormDialog.value.flowType || null,
      });
      Alert.success("类型已更新");
    }
    typeFormDialog.value.visible = false;
    await loadTypes();
  } catch (err) {
    console.error("保存类型失败:", err);
    Alert.error("保存失败，请检查名称是否重复");
  } finally {
    typeFormSaving.value = false;
  }
};

const openRulesDialog = (row: UserTypeRow) => {
  rulesDialog.value = {
    visible: true,
    typeId: row.id,
    name: row.name,
    text: row.textPatterns.join("\n"),
    csv: row.csvSources.join("\n"),
  };
};

const parseRuleLines = (value: string): string[] =>
  Array.from(
    new Set(
      value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  );

const saveRules = async () => {
  rulesSaving.value = true;
  try {
    await doApi.post("api/entry/flow/type/rule/save", {
      typeId: rulesDialog.value.typeId,
      text: parseRuleLines(rulesDialog.value.text),
      csv: parseRuleLines(rulesDialog.value.csv),
    });
    rulesDialog.value.visible = false;
    Alert.success("关联规则已保存");
    await loadTypes();
  } catch (err) {
    console.error("保存关联规则失败:", err);
    Alert.error("保存失败，请检查规则是否已被其他类型使用");
  } finally {
    rulesSaving.value = false;
  }
};

const openDeleteDialog = (row: UserTypeRow) => {
  if (row.isSystem) {
    Alert.warning("系统预置类型不允许删除");
    return;
  }
  deleteDialog.value = {
    visible: true,
    id: row.id,
    name: row.name,
    flowCount: row.flowCount,
    reassignToTypeId: null,
  };
};

const confirmDelete = async () => {
  if (
    deleteDialog.value.flowCount > 0 &&
    !deleteDialog.value.reassignToTypeId
  ) {
    Alert.error("请选择流水迁移目标类型");
    return;
  }

  deleteSaving.value = true;
  try {
    await doApi.post("api/entry/flow/type/delete", {
      id: deleteDialog.value.id,
      reassignToTypeId: deleteDialog.value.reassignToTypeId,
    });
    deleteDialog.value.visible = false;
    Alert.success("类型已删除");
    await loadTypes();
  } catch (err) {
    console.error("删除类型失败:", err);
    Alert.error("删除失败，请稍后重试");
  } finally {
    deleteSaving.value = false;
  }
};

const hisFlowTypeConvert = () => {
  Confirm.open({
    title: "历史数据重算",
    content:
      "将按当前类型规则重新计算所有历史流水：先匹配名称/备注。" +
      (typeAiSetting.value.enabled
        ? "未命中的支出流水会调用 AI 识别；AI 没有有效结果时，再按原始交易分类精确匹配。"
        : "未命中再按原始交易分类精确匹配。") +
      "仍未命中的原始分类会自动补入类型表。确定继续？",
    confirmText: "开始重算",
    cancelText: "取消",
    confirm: () => {
      doApi
        .post<{ scanned: number; updated: number }>(
          "api/entry/flow/type/remap",
          {},
        )
        .then((res) => {
          if (res?.updated > 0) {
            Alert.success(
              `重算完成：检查 ${res.scanned} 条，更新 ${res.updated} 条`,
            );
          } else {
            Alert.info(
              `重算完成：检查 ${res?.scanned ?? 0} 条，没有需要更新的流水`,
            );
          }
          loadTypes();
        })
        .catch((err) => {
          Alert.error("历史数据重算失败");
          console.error(err);
        });
    },
    cancel: () => {
      Alert.info("已取消历史数据重算");
    },
  });
};

onMounted(() => {
  loadTypes();
  ensureTypeAiSetting();
});
</script>

<style scoped></style>
