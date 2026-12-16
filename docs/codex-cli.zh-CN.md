# 在 Pixel Agents 中查看 Codex 和 OpenCode

[English guide](codex-cli.md) · [返回 README](../README.md)

如果你在 Windows 桌面应用里通过 SSH 让另一台机器上的 Codex 工作，**把 Pixel Agents 和 Codex Hook 配置在运行任务的主机上**。Windows 只需要浏览器。下文以 Mac 作为主机，示例中的 `/work` 代表存放项目的目录。

## 已经部署好了，日常怎么用

1. 打开办公室。局域网直连时，在 Windows 浏览器访问 `http://主机局域网IP:3100/`。如果使用下文的 SSH 转发，打开 [http://127.0.0.1:13100/](http://127.0.0.1:13100/)。
2. 照常在桌面应用里给远程 Codex 发任务。主机收到匹配目录的 Hook 事件后，办公室会出现一个 **Codex** 小人。服务刚重启时，已有的 Codex 会话要等下一次有效事件才会出现。
3. 当 Codex 在目标仓库或 worktree 里执行 `opencode run` 时，办公室会为每个活跃的 OpenCode 会话显示一个小人。现有委派命令和协作规范都可以保留。
4. 点击右侧头像定位小人，或将鼠标悬停在小人上。例如，`OpenCode: Edit` 表示检测到编辑工具，`api · OpenCode · feature/report` 依次表示项目、工具和 worktree 分支。多个会话即使在同一分支，也各有一张卡片。

办公室分别展示两个工具的会话，无法据此确定某个 OpenCode 任务由哪个 Codex 会话发起。继续在原客户端下达任务、处理审批和查看结果。办公室里的 **+** 按钮用于启动 Claude Code。

| 页面显示                                          | 含义                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `Working`                                         | 正在工作，当前还没有可显示的工具名称。                                        |
| `Codex: Bash`、`OpenCode: Read`、`OpenCode: Edit` | 检测到执行命令、读取或编辑等工具操作。                                        |
| `Waiting for input`                               | Codex 上报了等待审批的事件，请回到原客户端处理。OpenCode 暂无独立的审批提示。 |
| `Idle` 或完成勾号                                 | 当前空闲或本轮已结束。任务是否成功要看原客户端的结果。                        |

如果希望**工作时一直显示标签**，请在有设置权限的办公室进入 **Settings → Agents → Labels**，开启 **Agent Is Working**，在 **Resting Parts** 勾选 **Activity、Directory、Name、Branch**。鼠标悬停或选中时展示的字段由 **Hovered Parts** 控制。

## 首次部署

### 1. 在主机上构建这个分支

使用仓库 [`.nvmrc`](../.nvmrc) 指定的 Node.js 主版本。OpenCode 监控需要 Node.js 22.13 或更高版本，并使用兼容的 OpenCode v2 数据库，已验证 OpenCode 2.5.1。

在 Pixel Agents 仓库根目录运行以下命令。使用本仓库构建的 `dist/cli.js`，以确保包含这里介绍的参数。

```sh
node --version
npm ci
npm run package
node dist/cli.js --help
```

### 2. 按需要接入 Codex 和 OpenCode

**Codex** 支持独立网页版和 VS Code 面板。远程桌面会话需要主机上的 Codex 实际发送生命周期事件。普通网页聊天不会触发这些事件。

在主机的 Pixel Agents 仓库运行下面两行命令，记下 Node 和 Hook 脚本的绝对路径。SSH 环境可能没有加载终端里的 Node 版本管理器。

```sh
node -p "process.execPath"
node -p "require('node:path').resolve('dist/hooks/codex-hook.js')"
```

1. 以运行 Codex 的账号打开 `~/.codex/hooks.json`。若指定了 `CODEX_HOME`，使用该目录里的 `hooks.json`。
2. 参照[完整的 8 个事件配置](codex-cli.md#register-the-hook-in-codex)，把示例命令中的 Node 和脚本路径换成前面两条命令输出的绝对路径。已有配置时，向各事件数组追加条目，保留原来的 Hook。
3. 在主机上新开一个 Codex CLI 会话，运行 `/hooks`，核对并信任刚添加的 Pixel Agents Hook。启动办公室后，在监控目录内发送一个新任务验证。

**OpenCode** 目前支持独立网页版。启动时加 `--watch-opencode` 即可，无需安装插件或给命令套一层脚本。只看 OpenCode 时可以跳过 Codex Hook 配置。只看 Codex 时可以省略 `--watch-opencode`。

### 3. 选择一种访问方式

用与编码任务相同的系统账号，在主机的 Pixel Agents 仓库执行启动命令。更换启动参数前，先停止占用同一端口的旧 Pixel Agents 服务。业务服务和编码任务可以继续运行。

#### 通过 SSH 转发访问

在主机上启动办公室，默认只监听本机回环地址。

```sh
node dist/cli.js --port 3100 --no-terminal --watch-root /work --watch-opencode
```

在 Windows PowerShell 里把 `user@host` 换成 SSH 登录目标，执行以下命令并保持窗口打开。桌面应用已连接 SSH 时，浏览器仍可能需要单独的端口转发。

```powershell
ssh -N -L 13100:127.0.0.1:3100 user@host
```

在 Windows 打开 [http://127.0.0.1:13100/](http://127.0.0.1:13100/)。

#### 在可信局域网内直接访问

在主机上改用下面的启动命令，再从 Windows 打开 `http://主机局域网IP:3100/`。例如，主机 IP 为 `192.168.1.20` 时，浏览器地址为 `http://192.168.1.20:3100/`。

```sh
node dist/cli.js --host 0.0.0.0 --port 3100 --no-terminal --watch-root /work --watch-opencode
```

`0.0.0.0` 让服务监听所有 IPv4 网卡。能访问该端口的设备都可以看到项目名、分支名和工具状态。只查看时使用不带 `?token=` 的地址，妥善保管启动时打印的带令牌链接。`--no-terminal` 会禁用网页内置终端。

## 监控多个项目和 worktree

默认范围包括启动目录（VS Code 中为工作区目录）、办公室已配置的目录及其子目录。`--watch-root` 只扩展 Codex 和 OpenCode 的监控范围，不会把目录加入启动菜单。多个工作区可以重复传参。

```sh
node dist/cli.js --port 3100 --no-terminal --watch-opencode --watch-root /work --watch-root /projects
```

例如，主仓库是 `/work/api`，两个 worktree 分别在 `~/.codex/worktrees/report/api` 和 `~/.codex/worktrees/approval/api`。只要它们是该仓库登记的 Git worktree，监控 `/work` 就能覆盖两者。无需为每条分支单独配置，也无需开启 **Watch All Sessions**。

- 运行 `git -C /work/api worktree list` 查看关联关系。目录同名的独立克隆需要单独纳入监控范围。
- 同一会话在已监控的 worktree 间移动时，办公室会保留原来的小人并更新分支。分离 HEAD 时显示短提交号。观察功能不会创建、切换或删除 worktree。
- 如需观察其他项目，可在有设置权限的办公室开启 **Settings → General → Watch All Sessions**。这会扩大可见范围。

## 验证新任务和续跑

如果 Codex 已在委派工作，直接观察已有任务即可。也可以在主机的目标仓库里手动运行以下示例。示例会实际调用 OpenCode，可能消耗模型额度。

```sh
cd /work/api
opencode run "只读检查 README，概括测试命令，不修改文件。"
opencode session list -n 5
```

在最近的会话列表中找到刚才的任务，将下面的 `SESSION_ID` 替换为对应的 OpenCode 会话 ID。办公室右侧的角色编号不能用于续跑。

```sh
opencode run --session SESSION_ID "继续列出运行这些测试所需的依赖，不修改文件。"
```

Pixel Agents 每秒检查一次 OpenCode 的活动状态，启动时也能发现正在运行的任务。任务结束后卡片保留 30 秒，期间续跑会复用原卡片。稍后续跑会重新出现。关闭卡片只隐藏该次运行，底层任务继续执行。Codex 正常退出时会通过 `SessionEnd` 移除小人。

## 排查问题

| 现象                     | 优先检查                                                                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 打不开页面       | 在主机打开 [健康检查](http://127.0.0.1:3100/api/health)，确认返回 `"status":"ok"`。再核对 SSH 转发端口，或局域网监听地址及防火墙。                                         |
| 只看到当前仓库           | 检查启动命令是否包含项目父目录的 `--watch-root`，并用 `git worktree list` 核对关联。                                                                                       |
| 看不到 Codex             | 确认 Hook 装在执行任务的主机和账号下，核对路径与 `/hooks` 信任状态，再发一次新任务。                                                                                       |
| 看不到 OpenCode          | 确认启动了独立网页版并带 `--watch-opencode`，检查 Node 版本、数据库位置和日志中的 `OpenCode unavailable`。历史空闲会话、已归档会话、超过 15 分钟无更新的忙碌会话不会显示。 |
| 看不到某个瞬间完成的工具 | 两次轮询之间开始并结束的 OpenCode 操作可能不会显示。可在原终端查看完整记录。                                                                                               |
| 小人没有文字             | 点击右侧头像或悬停，检查标签字段设置。默认只在选中或悬停时显示。                                                                                                           |

## 数据范围和关闭方式

Codex Hook 只向本机经过认证的 Pixel Agents 服务发送会话 ID、工作目录、事件名和可选的工具名、工具 ID。OpenCode 观察器以只读方式打开 `$XDG_DATA_HOME/opencode/opencode.db`，未设置该变量时使用 `~/.local/share/opencode/opencode.db`。它只查询会话和当前工具的状态信息。两种方式都不会将提示词、工具参数、输出或对话正文发送到办公室。

如需关闭 Codex 监控，从主机的 `hooks.json` 移除本次添加的条目。如需关闭 OpenCode 监控，重新启动 Pixel Agents 时去掉 `--watch-opencode`。
