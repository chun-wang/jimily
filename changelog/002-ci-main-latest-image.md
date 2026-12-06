# 002 - 主分支推送构建 latest 镜像

## 目的

让 `main` 分支每次推送都触发 Docker 多架构镜像构建，并更新 `dingdangdog/jimily:latest`；保留原有 `vX.Y.Z` 标签发布流程。

## 改动

- `.github/workflows/docker-release.yaml`
  - `on.push` 增加 `branches: [main]`，同时保留 `tags: [v*.*.*]`。
  - `Get version`：
    - 标签推送：从 `vX.Y.Z` 取版本号（预发布标签取基础版本，如 `v5.1.6-rc.1` → `5.1.6`）。
    - `main` 推送：读取 `package.json` 的 `version`。
  - 新增 `Compute image tags`：
    - 所有触发都生成 `dingdangdog/jimily:latest`。
    - 标签推送额外生成 `dingdangdog/jimily:<version>`。
  - `docker/build-push-action` 的 `tags` 改为使用上述步骤输出。
  - `github_release` 增加 `if: startsWith(github.ref, 'refs/tags/')`，仅标签推送创建 GitHub Release；`main` 构建只发布镜像。

## 影响范围

- 仅影响 GitHub Actions 的触发条件、镜像标签与 Release 创建。
- `main` 每次推送会消耗一次多架构构建；`latest` 将跟随 `main` 最新一次构建。
- `vX.Y.Z` 标签仍生成版本号标签与 `latest`，并创建/更新 Release。

## 是否需要数据库迁移

不需要。

## 验证结果

- 使用本地 `yaml` 解析 `.github/workflows/docker-release.yaml` 通过，确认：
  - 触发条件为 `branches: [main]` + `tags: [v*.*.*]`
  - `github_release` 条件为 `startsWith(github.ref, 'refs/tags/')`
- 未在 GitHub Actions 上实际执行（需推送后验证 Docker Hub 登录、secrets 与构建结果）。

## 未做事项

- 未修改 `Dockerfile` 中硬编码的 `NUXT_APP_VERSION="5.1.6"`；`main` 构建的镜像标签为 `latest`，但应用内版本号仍可能滞后。
- 未处理 `main` 与标签构建并发时同时更新 `latest` 的竞态；两者使用各自 `github.ref` 的 concurrency group。
- 未更新 README 中关于发布流程的说明。
