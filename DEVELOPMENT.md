# Simple Loop 开发与部署

## 本地运行

下载项目后，在项目文件夹里运行以下命令，再打开 [本地播放器](http://127.0.0.1:8765/)。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

播放器由静态文件组成，出题和验解都在浏览器中运行。进度、收藏和用时按网址保存在当前浏览器中。

## 部署到 GitHub Pages

站点可运行在仓库子路径下，无需安装依赖。工作流将 `index.html`、`rules.html`、`style.css` 和浏览器脚本打包到 `dist/`。[部署工作流](.github/workflows/pages.yml)

1. 将播放器源码和部署工作流推送到 GitHub 仓库的 `main` 分支。
2. 进入仓库的 **Settings → Pages**，在 **Build and deployment** 下将 **Source** 设为 **GitHub Actions**。[GitHub 设置说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. 在 **Actions** 中打开 **Deploy Simple Loop to GitHub Pages**，选择 **Run workflow** 并运行 `main`。部署成功后，工作流会显示站点地址。

之后，推送到 `main` 的播放器资源或工作流改动会触发重新部署。

## 生成与验解

浏览器通过 Web Worker 生成新题。生成器从合法回路出发，用 2×2 局部收缩、扩张和拐角翻转调整黑格。模拟退火根据未确定边数和黑格数给候选盘面评分。20×20 优先将四条 10×10 回路拼成起点，再对整张盘面退火和验解。

求解器用白格度数、禁止提前闭环和交替环等约束确定边的状态。传播后仍有未确定边时，再搜索是否存在第二个解。播放器只接收已经证明恰有一解的题目。遇到部分 20×20 种子时，搜索可能耗尽预算，页面会尝试下一个种子。

## 测试与基准

在项目根目录用 Node.js 运行以下命令。

```sh
node --test tools/solver.test.mjs
node tools/benchmark.mjs 5
```

测试覆盖 4×4 的全部黑格布局、预算耗尽的判定和首题复现。基准按盘面大小运行固定种子，并输出耗时、黑格数和验解状态。

## 参考资料

- [界面设计规范](DESIGN.md)
- [生成算法的早期实验与构想](generate_algorithm_idea.md)
