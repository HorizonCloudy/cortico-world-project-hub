# 蓝图模块包规范(blueprint-pack@1)

模块包是一个 zip 文件,导入到某个项目的蓝图模块库里。它只提供**文本模块**,不含可执行代码:包里的任何内容都不会被当作命令或脚本运行。

## 一、包结构

```text
my-pack.zip
├── blueprint-pack.json         可选:清单。有就按清单,没有就自动发现
├── skills/
│   └── grilling/
│       └── SKILL.md            自动发现:每个 SKILL.md 一个模块
└── agents/
    └── reviewer.md             自动发现:每个 agents/*.md 一个模块
```

读取上限(防 zip 炸弹):最多 2000 个条目、单条解压后最多 1 MB、总量最多 20 MB。只读文本条目,不写磁盘,条目名不会当作文件路径使用。

## 二、清单(可选)

`blueprint-pack.json` 存在时必须合法,不会静默退回自动发现。

```json
{
  "schema": "project-hub/blueprint-pack@1",
  "name": "mattpocock-skills",
  "version": "1.0.0",
  "description": "一句话说明这个包",
  "modules": [
    { "name": "grilling", "category": "澄清", "text": "一次只问一个会改变做法的问题。" },
    { "name": "阈值判断", "category": "审查", "text": "低于 {{阈值}} 就拒绝。", "params": ["阈值"] }
  ]
}
```

| 字段 | 必填 | 规则 |
|---|---|---|
| `schema` | 是 | 必须是 `project-hub/blueprint-pack@1` |
| `name` | 否 | 包名,缺省用 zip 文件名;≤120 字;会记在每个模块的来源上 |
| `version` / `description` | 否 | 仅展示 |
| `modules` | 是 | 至少一条，最多 400 条 |
| `modules[].name` | 是 | 包内唯一,≤120 字 |
| `modules[].category` | 否 | ≤64 字，缺省「导入」 |
| `modules[].text` | 否 | 模块正文,导入时截断到 4000 字 |
| `modules[].params` | 否 | 参数名数组;非空即为 V2,正文必须用到每个 `{{参数}}` |

## 三、自动发现(没有清单时)

- 每个 `SKILL.md`:模块名取 frontmatter 的 `name:`,没有就取所在目录名;分类取 frontmatter 的 `category:`,没有就是「技能」。
- 每个 `agents/*.md`:模块名取 frontmatter 的 `name:` 或文件名;分类是「角色人设」。
- frontmatter 指文件开头 `---` 包起来的简单 `key: value` 行。
- 其他文件忽略。

## 四、导入后的形态

- 每个模块带来源包名(`pack`),在模块库里显示为「包名 · 分类」。
- 同名同包的模块重复导入时跳过;一次最多导入 150 个模块。
- 模块只是文本:可以在技能节点里多选拼接，可以在拼接提示词节点里汇总，也可以随时删除(仍有节点引用时拒绝删除)。
