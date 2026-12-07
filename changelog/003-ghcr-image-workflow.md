# 003 - 新增 GHCR 镜像构建工作流

## 目的

新增一个独立的 GitHub Actions 工作流，把 Docker 镜像构建并推送到当前仓库所有者的 GitHub Container Registry（GHCR），不依赖 Docker Hub secrets。

## 改动

- 新增 `.github/workflows/ghcr-image.yaml`
  - 镜像名：`ghcr.io/chun-wang/jimily`
  - 触发：`push` main、`pull_request` main、`workflow_dispatch`
  - 权限：`contents: read`、`packages: write`
  - 使用 `GITHUB_TOKEN` 登录 GHCR，不再需要 `DOCKER_USERNAME` / `DOCKER_PASSWORD`
  - PR 只构建不推送；push main / 手动触发时推送
  - `docker/metadata-action` 生成 branch、sha、semver 与 main 的 `latest` 标签
  - 使用 QEMU + Buildx 构建 `linux/amd64,linux/arm64`，启用 GitHub Actions 缓存

## 影响范围

- 新增一个独立工作流；原 `.github/workflows/docker-release.yaml` 未修改，仍按原逻辑触发 Docker Hub 构建与 Release。
- `main` 推送时两个工作流都会运行：GHCR 工作流正常推送；Docker Hub 工作流仍需要配置 `DOCKER_USERNAME` / `DOCKER_PASSWORD`，否则会在登录步骤失败。
- 首次推送后，GHCR 包默认可能是 private，需要在 GitHub Package 设置中改为 public（如果部署端需要匿名拉取）。

## 是否需要数据库迁移

不需要。

## 验证结果

- 使用本地 `yaml` 解析 `.github/workflows/ghcr-image.yaml` 通过。
- 未在 GitHub Actions 上实际执行，需推送后验证 `GITHUB_TOKEN` 的 `packages: write` 权限、GHCR 包名与多架构构建结果。

## 未做事项

- 未删除或修改原 Docker Hub 工作流；如不再使用 Docker Hub，可删除 `docker-release.yaml` 或调整其触发条件，避免重复/失败运行。
- 未更新 `README.md` 与 `docker/docker-compose-demo.yaml` 中的镜像地址；它们仍指向 `dingdangdog/jimily`。
- 未增加 `v*.*.*` 标签触发；当前 semver 标签规则只在手动选择标签或后续补充标签触发时才会生效。
