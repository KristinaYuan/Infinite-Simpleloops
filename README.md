# Simple Loop · Loop Notebook

在浏览器里生成和解答 Simple Loop 谜题。支持 10×10、12×12、15×15 和 20×20。用横线和竖线连接相邻白格，让一条闭合回路恰好经过每个白格一次。

## 开始玩

在线版目前是私有站点，使用发布它的 ChatGPT 账号访问。 [打开 Simple Loop](https://simple-loop-folio.coygiraffe256.chatgpt.site)

本地运行时，在项目根目录执行以下命令，再打开 [本地播放器](http://127.0.0.1:8765/)。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

### 操作

- 鼠标左键连线，右键打叉。可以点击两格之间，也可以从格子中心拖动。重复同一种操作可擦除标记。
- 触屏上轻点两格之间连线，长按打叉。
- 用键盘时，先聚焦盘面，再用方向键移动，按住 Shift 加方向键标记。L 选连线，X 选打叉。Ctrl/⌘+Z 撤销，加 Shift 重做。
- **Hint** 高亮一条边并给出依据，点 **Apply Hint** 应用。**Check** 标出冲突。**Trial mode** 可以试填，再选择保留或放弃。

**Share** 生成可复现同一道题的链接，**Print** 输出空白题。进度、收藏和用时保存在当前浏览器的当前网址下。在线版、本地版和将来的 GitHub Pages 版各自保存。

## 部署到 GitHub Pages

站点可运行在仓库子路径下，无需安装依赖。[部署工作流](.github/workflows/pages.yml) 将 `index.html`、`rules.html`、`style.css` 和浏览器脚本打包到 `dist/`。

1. 将播放器源码和部署工作流推送到 GitHub 仓库的 `main` 分支。
2. 进入仓库的 **Settings → Pages**，在 **Build and deployment** 下将 **Source** 设为 **GitHub Actions**。 [GitHub 设置说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. 在 **Actions** 中打开 **Deploy Simple Loop to GitHub Pages**，选择 **Run workflow** 并运行 `main`。部署成功后，工作流会显示站点地址。

之后，推送到 `main` 的播放器资源或工作流改动会触发重新部署。

## 生成与验解

浏览器通过 Web Worker 生成新题。生成器从合法回路出发，用 2×2 局部收缩、扩张和拐角翻转来调整黑格。模拟退火根据未确定边数和黑格数给候选盘面评分。20×20 优先将四条 10×10 回路拼成起点，再对整张盘面退火和验解。

求解器用白格度数、禁止提前闭环和交替环等约束确定边的状态。传播仍有未确定边时，再搜索是否存在第二个解。播放器只接收已经证明恰有一解的题目。遇到部分 20×20 种子时，搜索可能耗尽预算，页面会尝试下一个种子。

### 测试与基准

在项目根目录用 Node.js 运行以下命令。

```sh
node --test tools/solver.test.mjs
node tools/benchmark.mjs 5
```

测试覆盖 4×4 的全部黑格布局、预算耗尽的判定和首题复现。基准按盘面大小运行固定种子，并输出耗时、黑格数和验解状态。

## 参考资料

- [界面设计规范](DESIGN.md)
- [生成算法的早期实验与构想](generate_algorithm_idea.md)
