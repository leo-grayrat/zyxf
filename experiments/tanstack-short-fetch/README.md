# v6 普通请求短路径（仅实验）
沿 #66–67 已实测的核心差距，固定 v6 c14ccc74b283ff9956f0fe3a9a7fdc88f48c83af。同一 Chromium、预构造50文件数据，手写对照、原版、两个独立候选及组合。核心5000次9轮，React5000次7轮，有限回收分别测读取/不读取 signal；另有无限回收核心。保证每个样本请求数和缓存数据，保留渲染计数。
- lazy：仅真正读取 signal/内部 fetchSignal 时才创建 AbortController；若先取消后访问，仍返回已取消信号。公开 signal 属性描述符保持，但内部 symbol 从 data descriptor 变为 getter，这是明确的兼容性差异，不能称为无条件等价。无限查询和持久化相关路径需要额外审查。
- options：无缓存监听者、无 initialData、无函数 staleTime 的新查询，已经初始化配置时直接 fetch，不再调用 setOptions；已有查询仍应用新配置。额外一次 Map 查找用于判断是否新建。自定义 QueryCache/QueryClient 的重入和覆盖仍需完整测试。
- 契约复用 #66，增加先取消后读 signal、同 key 更新 queryFn、缓存新增监听者、staleTime 回调、注册默认配置。候选只验证公共 signal 属性及内部 symbol 值，不断言 symbol 描述符不变。无上游修改。
初始状态不能直接共享：query.state 初始时与 resetState 指向同一对象，外部可持有该引用，直接丢弃或共享会改变语义。暂不将其纳入优化。