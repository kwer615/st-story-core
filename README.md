# 书页之间

SillyTavern 的记忆与状态扩展。点开 k喵，查看人物、物品、世界动态，回查旧事，核对本轮实际送进请求的材料。可以配合不同角色卡使用，不要求角色卡有预设剧情。

## 安装

网页端和 SQLite 服务端各装一次。使用 SillyTavern 1.18.0 或更新版本、Node.js 22.13 或更新版本。升级前先备份已有插件目录和账号数据目录里的 `story-core`。

### 方法一　用 Git 链接安装

1. 在酒馆顶部打开 **扩展 → 安装扩展**（Install extension），粘贴下面这行地址，确认安装。没有安装 Git 的电脑请先装 Git，或用方法二。已有同名扩展时请从原位置更新，避免同时装个人版和全局版。

   ```text
   https://github.com/kwer615/st-story-core.git
   ```

2. 这一步装好的是网页端。如果服务器已经安装配套服务端，直接刷新页面即可。使用托管酒馆时可向管理员确认。首次自建请关闭酒馆，选一种方式装服务端。

   - 下载 [服务端单独安装包](https://github.com/kwer615/st-story-core/releases/download/v1.0.0-beta.2/st-story-core-server-1.0.0-beta.2.zip)，将其中的 `plugins` 目录合并到含有 `config.yaml` 的酒馆根目录。
   - 熟悉命令行的用户也可以在酒馆根目录执行下方命令。已有 `plugins/st-story-core` 时不要重复克隆。

   ```sh
   git clone https://github.com/kwer615/st-story-core.git plugins/st-story-core
   ```

3. 检查 `plugins/st-story-core/package.json` 存在，在 `config.yaml` 中启用 `enableServerPlugins: true`。服务端插件能在电脑上运行代码，只安装可信来源的插件。启动酒馆，刷新浏览器。

参见酒馆官方的[扩展安装说明](https://docs.sillytavern.app/extensions/)和[服务端插件说明](https://docs.sillytavern.app/for-contributors/server-plugins/)。

### 方法二　一次安装前后端

关闭酒馆，下载 [完整安装包](https://github.com/kwer615/st-story-core/releases/download/v1.0.0-beta.2/st-story-core-1.0.0-beta.2.zip)。解压后把 `public`、`plugins` 合并到酒馆根目录，只覆盖本扩展的同名文件。按方法一第 3 步启用服务端插件并启动酒馆。GitHub 自动生成的 Source code 是开发源码。

- 网页端位于 `public/scripts/extensions/third-party/st-story-core/manifest.json`。用方法一安装到个人账号时，文件在该账号的扩展目录。
- 服务端位于 `plugins/st-story-core/package.json`。若提示服务端未更新，检查目录是否多套了一层，并确认已重启酒馆进程。

### 初次使用

打开一张角色卡，点击 k喵，确认顶部显示存档已连接。在「模型与设置 → 模型方案」新增方案，填接口地址和密钥，拉取或手填模型名并保存。到「模型分配」给召回、记忆、状态更新和世界演化选方案。向量与重排可分别开启。用一段新对话检查「后台任务」的结果。

### 卡片模板

内置通用模板。角色卡作者可以单独分享模板 JSON，扩展不附带任何特定角色卡的模板或原著正文。

1. 打开相应角色卡，从「模型与设置 → 卡片模板」或「状态 → 自定义 → 卡片模板」进入。
2. 点「导入」选择作者提供的 JSON，或自行添加栏目。按归属分别编辑主角、场景、人物、物品和世界演化。下方可调整四个渠道的提示词。
3. 点「保存到当前卡」。切换角色卡后使用各自的模板。导出只包含栏目、模板名称、基础模式和提示词。恢复默认保留已有状态与记忆。

人物栏目随各自档案保存。物品通过持有人和物名区分，点开物品可看详情。耗尽后清掉对应附加记录。世界变化要有本局依据，计划不会直接记为玩家的经历。

## 记忆和数据

- 事件索引用于定位，仍可从当前聊天分支查找玩家原话与旧正文。编辑或删除聊天会影响原话回查。重要记录请自己备份。
- 「本轮请求」可以检查进入请求的材料。「记忆 → 重新总结」可以按 AI 回复范围重算选定内容。重新计算会调用所选模型。
- 本地服务按酒馆账号使用 SQLite 保存数据。模型密钥、历史、原著和个人设置均属私人数据，勿上传自己的账号数据目录。模型请求会将相关输入、正文、旧记录和设定发送给选定的服务。开启向量、重排或原文检索后，对应服务也可能收到候选片段。仅使用自己信任的接口。
- 本版经过构造数据测试和隔离浏览器检查，不保证所有模型都能按要求返回完整字段。遇到问题请提供版本、复现步骤和脱敏后的报错，勿附密钥或私人存档。

## 从源码检查与打包

使用 Node.js 自带的测试和 SQLite。以下命令在仓库根目录执行。

```sh
npm test
node test/long-source.mjs
node scripts/package.mjs ./story-install
```

最后一条命令要求输出目录尚不存在。将生成目录中的内容打成 ZIP 即可，解压时第一级应直接看到 public 和 plugins。
