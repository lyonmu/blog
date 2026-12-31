---
title: "如何给 Suricata 增加 Kafka 输出"
pubDatetime: 2026-12-31T12:50:00+08:00
description: "以一条 Flow 日志为例，从 Suricata 的 EVE FileType 接口入手，梳理 Kafka 输出模块的注册、配置解析、异步投递、运行时统计和资源释放。"
tags:
  - suricata
  - kafka
  - librdkafka
  - 源码解析
draft: false
---

## 实现目标

给 Suricata 的 EVE 日志增加 Kafka 输出能力，使用 `librdkafka` 将每条 EVE JSON 事件作为一条独立的消息发送到 Kafka。

编译时启用 Kafka 支持后，就可以在 `suricata.yaml` 的 `eve-log` 中指定 `filetype: kafka`：

```yaml
outputs:
  - eve-log:
      enabled: yes
      filetype: kafka
      kafka:
        brokers: "192.168.1.101:9092,192.168.1.102:9092"
        topic: suricata-eve
        client-id: suricata
        compression: lz4
        acks: 1
      types:
        - alert
        - http
        - dns
        - tls
        - flow
```

主要实现以下功能：

- 多个工作线程共享一个 Kafka Producer，异步投递 EVE 日志。
- 支持配置消息压缩方式、ACK 策略、SASL 认证和 SSL 加密。
- 支持在初始化时按需创建 Topic。
- 统计消息积压、投递成功、投递失败及消息丢弃情况。
- Suricata 退出时，限时等待剩余消息完成投递。

## 如何找到 Suricata 的日志输出接口

从配置模板 `suricata.yaml.in` 入手，先看默认的 EVE 日志配置：

```yaml
outputs:
  - eve-log:
      enabled: yes
      filetype: regular
      filename: eve.json
      types:
        - alert
        - http
        - dns
        - tls
        - flow
```

这里主要关注两个配置：

- `types` 决定生成哪些类型的事件日志。
- `filetype` 决定生成的事件日志通过什么方式输出。

把 Flow 日志从本地文件改为发送到 Kafka，日志中的字段不需要变化。因此，应该从 `filetype` 的实现入手，而不需要修改每一种事件的日志生成逻辑。

### EVE FileType

在 `src/output-eve.h` 中可以找到 `SCEveFileType` 结构体：

```c
typedef struct SCEveFileType_ {
    const char *name;
    SCEveFileTypeInitFunc Init;
    SCEveFileTypeThreadInitFunc ThreadInit;
    SCEveFileTypeWriteFunc Write;
    SCEveFileTypeThreadDeinitFunc ThreadDeinit;
    SCEveFileTypeDeinitFunc Deinit;
    TAILQ_ENTRY(SCEveFileType_) entries;
} SCEveFileType;
```

Suricata 通过这套接口管理 EVE 输出模块的生命周期。

| 成员           | 作用                                      |
| -------------- | ----------------------------------------- |
| `name`         | 输出类型名称，对应配置文件中的 `filetype` |
| `Init`         | 初始化一个 EVE 输出实例                   |
| `ThreadInit`   | 初始化写入线程相关的资源                  |
| `Write`        | 写入一条已经格式化的 EVE 日志             |
| `ThreadDeinit` | 释放线程相关资源                          |
| `Deinit`       | 释放输出实例相关资源                      |
| `entries`      | 将输出类型挂到已注册的输出类型链表中      |

同一个头文件还声明了两个用于注册和查找输出类型的函数：

```c
bool SCRegisterEveFileType(SCEveFileType *);
SCEveFileType *SCEveFindFileType(const char *name);
```

具体实现在 `src/output-eve.c` 中。Suricata 通过一个尾队列维护已经注册的 EVE 输出类型：

```c
static TAILQ_HEAD(, SCEveFileType_) output_types =
    TAILQ_HEAD_INITIALIZER(output_types);
```

`SCRegisterEveFileType()` 检查名称是否与内置类型或已经注册的类型冲突，然后将新的输出类型添加到队列中。

`SCEveFindFileType()` 根据配置文件中的名称查找对应的输出类型：

```c
SCEveFileType *SCEveFindFileType(const char *name)
{
    SCEveFileType *plugin = NULL;
    TAILQ_FOREACH (plugin, &output_types, entries) {
        if (strcmp(name, plugin->name) == 0) {
            return plugin;
        }
    }
    return NULL;
}
```

## 参考已有的输出模块

实现 Kafka 输出时，可以先参考 Suricata 中的两个模块：

- `src/output-eve-syslog.c`：通过 Syslog 输出 EVE 日志，适合用来了解如何注册输出类型、解析配置和写入日志。
- `src/output-eve-null.c`：不执行实际的写入操作，但实现了完整的生命周期接口，适合用来了解各个回调的参数和职责。

以 `src/output-eve-syslog.c` 为例，找到 `SyslogInitialize()` 函数：

```c
void SyslogInitialize(void)
{
    SCEveFileType *file_type = SCCalloc(1, sizeof(SCEveFileType));

    if (file_type == NULL) {
        FatalError("Unable to allocate memory for eve file type %s",
                OUTPUT_NAME);
    }

    file_type->name = OUTPUT_NAME;
    file_type->Init = SyslogInit;
    file_type->Deinit = SyslogDeInit;
    file_type->Write = SyslogWrite;
    if (!SCRegisterEveFileType(file_type)) {
        FatalError("Failed to register EVE file type: %s", OUTPUT_NAME);
    }
}
```

这里先创建 `SCEveFileType`，设置输出类型名称以及初始化、写入、资源释放等回调函数，最后调用 `SCRegisterEveFileType()` 完成注册。

继续搜索 `SyslogInitialize()` 的调用位置，可以在 `src/output-json.c` 中找到 `OutputJsonRegister()`：

```c
void OutputJsonRegister(void)
{
    OutputRegisterModule(MODULE_NAME, "eve-log", OutputJsonInitCtx);

    // 省略其他初始化逻辑

    SyslogInitialize();
    NullLogInitialize();
}
```

这里就是增加 Kafka 输出模块注册逻辑的位置。

## 增加 Kafka 输出模块

整个功能主要涉及以下文件：

| 文件                     | 操作 | 作用                          |
| ------------------------ | ---- | ----------------------------- |
| `src/output-eve-kafka.c` | 新增 | 实现 Kafka 输出模块           |
| `src/output-eve-kafka.h` | 新增 | 声明 Kafka 输出模块的注册函数 |
| `src/output-json.c`      | 修改 | 注册 Kafka 输出模块           |
| `src/Makefile.am`        | 修改 | 增加 Kafka 相关源文件和头文件 |
| `configure.ac`           | 修改 | 增加 Kafka 编译选项及依赖检查 |
| `suricata.yaml.in`       | 修改 | 增加 Kafka 配置示例           |

### 注册 Kafka 输出类型

在 `src/output-eve-kafka.h` 中声明注册函数：

```c
#ifndef SURICATA_OUTPUT_EVE_KAFKA_H
#define SURICATA_OUTPUT_EVE_KAFKA_H

void SCEveKafkaInitialize(void);

#endif
```

在 `src/output-eve-kafka.c` 中实现注册逻辑：

```c
void SCEveKafkaInitialize(void)
{
    static SCEveFileType file_type = {
        .name = "kafka",
        .Init = KafkaInit,
        .ThreadInit = KafkaThreadInit,
        .Write = KafkaWrite,
        .Deinit = KafkaDeinit,
    };
    if (!SCRegisterEveFileType(&file_type))
        FatalError("Kafka: failed to register EVE file type");
}
```

注册表中保存的是 `file_type` 的指针，因此这里使用 `static`，保证注册函数返回后，这个结构体仍然有效。

在 `src/output-json.c` 中引入 `output-eve-kafka.h`，然后在 `OutputJsonRegister()` 中增加注册调用：

```c
SyslogInitialize();
NullLogInitialize();
#ifdef HAVE_LIBRDKAFKA
    SCEveKafkaInitialize();
#endif
```

### 根据配置初始化输出实例

注册输出类型和创建 Kafka Producer 是两个不同的步骤。注册时只需要告诉 Suricata，名称为 `kafka` 的输出类型对应哪些回调函数。

当 Suricata 读取一段 `eve-log` 配置时，`src/output-json.c` 中的 `OutputJsonInitCtx()` 才会根据 `filetype` 选择具体的输出模块：

1. 调用 `FileTypeFromConf()` 查找内置输出类型。
2. 如果返回 `LOGFILE_TYPE_NOTSET`，继续调用 `SCEveFindFileType()` 查找已注册的输出类型。
3. 找到 `kafka` 后，将类型设置为 `LOGFILE_TYPE_FILETYPE`，并保存对应的 `SCEveFileType` 指针。
4. 通过 `LogFileTypePrepare()` 调用模块的 `Init` 和 `ThreadInit` 回调。

因此，不需要在 `FileTypeFromConf()` 中再为 Kafka 增加一套单独的判断逻辑。

## EVE 日志是如何调用 Kafka 输出模块的

下面以一条 Flow 日志为例，沿着源码看一下 JSON 数据是如何传递到 `KafkaWrite()` 的。

### 生成 Flow 日志

源码位置：`src/output-json-flow.c`。

在 `JsonFlowLogger()` 函数中，Suricata 首先构建 JSON 数据，然后调用 `OutputJsonBuilderBuffer()`：

```c
static int JsonFlowLogger(ThreadVars *tv, void *thread_data, Flow *f)
{
    SCEnter();
    OutputJsonThreadCtx *thread = thread_data;

    MemBufferReset(thread->buffer);

    SCJsonBuilder *jb = CreateEveHeaderFromFlow(f, &thread->ctx->cfg);
    if (unlikely(jb == NULL)) {
        SCReturnInt(TM_ECODE_OK);
    }

    EveFlowLogJSON(thread, jb, f);

    OutputJsonBuilderBuffer(tv, NULL, f, jb, thread);
    SCJbFree(jb);

    SCReturnInt(TM_ECODE_OK);
}
```

其中：

- `CreateEveHeaderFromFlow()` 生成 EVE 公共字段。
- `EveFlowLogJSON()` 填充 Flow 相关字段。
- `OutputJsonBuilderBuffer()` 将构建完成的 JSON 交给日志输出模块。

### 将 JSON 写入 Buffer

源码位置：`src/output-json.c`。

在 `OutputJsonBuilderBuffer()` 中，Suricata 关闭 JSON 对象，将数据写入 `MemBuffer`，然后调用 `LogFileWrite()`。核心代码如下：

```c
SCJbClose(js);
MemBufferReset(*buffer);

// 省略前缀处理和 Buffer 扩容等逻辑

MemBufferWriteRaw((*buffer), SCJbPtr(js), (uint32_t)jslen);
LogFileWrite(file_ctx, *buffer);
```

### 调用具体的输出模块

源码位置：`src/util-logopenfile.c`。

`LogFileWrite()` 根据输出类型执行具体的写入操作。当类型为 `LOGFILE_TYPE_FILETYPE` 时，会调用已经注册的 `Write` 回调：

```c
if (file_ctx->type == LOGFILE_TYPE_FILETYPE) {
    file_ctx->filetype.filetype->Write(
        (const char *)MEMBUFFER_BUFFER(buffer),
        MEMBUFFER_OFFSET(buffer),
        file_ctx->filetype.init_data,
        file_ctx->filetype.thread_data
    );
}
```

这里的 `Write` 就是注册 Kafka 输出模块时指定的 `KafkaWrite()` 函数。整个调用过程如下：

```mermaid
flowchart TD
    Flow["JsonFlowLogger()"] --> Header["CreateEveHeaderFromFlow()"]
    Header --> Fields["EveFlowLogJSON()"]
    Fields --> Buffer["OutputJsonBuilderBuffer()"]
    Buffer --> Log["LogFileWrite()"]
    Log -->|"SCEveFileType.Write"| Write["KafkaWrite()"]
    Write --> Produce["rd_kafka_produce()"]
```

HTTP、DNS、TLS 等事件的字段由各自的日志模块生成。到了 `KafkaWrite()`，它们都已经是一段序列化好的数据，Kafka 输出模块无需再解析协议字段或重新构建 JSON。

## Kafka 上下文设计

Kafka 输出的具体实现在 `src/output-eve-kafka.c` 中。每个 Kafka 输出实例通过一个 `KafkaContext` 维护运行时信息：

```c
typedef struct KafkaContext_ {
    rd_kafka_t *rk;
    rd_kafka_topic_t *topic;
    pthread_t poll_thread;
    SC_ATOMIC_DECLARE(int, stopping);
    SC_ATOMIC_DECLARE(uint64_t, received);
    SC_ATOMIC_DECLARE(uint64_t, pending_bytes);
    SC_ATOMIC_DECLARE(uint64_t, dropped_queue);
    SC_ATOMIC_DECLARE(uint64_t, dropped_produce);
    SC_ATOMIC_DECLARE(uint64_t, delivered);
    SC_ATOMIC_DECLARE(uint64_t, failed);
    SC_ATOMIC_DECLARE(uint64_t, bytes_sent);
    TAILQ_ENTRY(KafkaContext_) entries;
} KafkaContext;
```

其中，`rk` 是 Producer 实例，`topic` 是 Topic Handle，`poll_thread` 负责处理异步回调，`stopping` 用于通知 Poll 线程退出。

多个工作线程和 Poll 线程都会访问这个上下文，因此消息数量、字节数以及退出标志通过 Suricata 提供的原子操作进行维护。

## Kafka 配置解析

配置解析主要由 `KafkaParseConfig()` 和 `KafkaValidateSecurity()` 完成。

Suricata 使用 `SCConfNode` 维护解析后的配置。在 `KafkaInit()` 中，首先获取 `eve-log` 下的 `kafka` 配置节点：

```c
const SCConfNode *node = SCConfNodeLookupChild(conf, "kafka");
```

然后在 `KafkaParseConfig()` 中通过 `SCConfNodeLookupChildValue()` 获取具体的配置参数：

```c
setup->topic = SCConfNodeLookupChildValue(node, "topic");
```

`brokers` 和 `topic` 是必填参数。对于能够直接映射到 `librdkafka` 的配置，通过下面的映射表进行转换：

```c
static const struct {
    const char *name;
    const char *property;
} options[] = {
    { "brokers", "bootstrap.servers" },
    { "client-id", "client.id" },
    { "compression", "compression.codec" },
    { "acks", "acks" },
    { "security-protocol", "security.protocol" },
    { "ssl-ca-location", "ssl.ca.location" },
    { "ssl-certificate-location", "ssl.certificate.location" },
    { "ssl-key-location", "ssl.key.location" },
    { "ssl-key-password", "ssl.key.password" },
    { "sasl-mechanism", "sasl.mechanism" },
    { "sasl-username", "sasl.username" },
    { "sasl-password", "sasl.password" },
};
```

例如，配置文件中的 `brokers` 对应 `librdkafka` 的 `bootstrap.servers`。`KafkaConfSet()` 调用 `rd_kafka_conf_set()` 写入对应的配置项，并检查返回值。

`KafkaValidateSecurity()` 负责检查安全协议和相关参数是否匹配。例如，配置了 `ssl-ca-location` 时，`security-protocol` 必须为 `ssl` 或 `sasl_ssl`。如果协议和证书配置不匹配，初始化会直接报错。

`topic-auto-create` 和 `topic-partitions` 由 Suricata 单独解析，用于控制是否主动创建 Topic 以及创建时的分区数量。

### Producer 默认配置

| 参数                           | 默认值     | 说明                              |
| ------------------------------ | ---------- | --------------------------------- |
| `client.id`                    | `suricata` | 客户端标识                        |
| `acks`                         | `1`        | 等待 Leader 确认                  |
| `allow.auto.create.topics`     | `false`    | 禁止隐式创建 Topic                |
| `queue.buffering.max.messages` | `100000`   | 最大缓冲消息数量                  |
| `queue.buffering.max.kbytes`   | `131072`   | 最大缓冲消息数据量，单位为 KiB    |
| `socket.timeout.ms`            | `30000`    | 网络请求超时时间，单位为毫秒      |
| `metadata.max.age.ms`          | `300000`   | Metadata 最大缓存时间，单位为毫秒 |
| `socket.keepalive.enable`      | `true`     | 启用 TCP Keepalive                |

消息数量和字节数两个限制同时生效。例如，每条 EVE 日志平均为 2 KiB 时，约 65536 条日志就能达到 128 MiB 的数据量上限，无需等到队列中积压 100000 条消息。

这里的 128 MiB 限制的是缓冲消息的数据量，并不是整个 Producer 的内存占用上限。

## Kafka Producer 初始化

Producer 的初始化主要在 `KafkaInit()` 函数中完成：

```text
KafkaInit()
    ├── 获取 Kafka 配置节点
    ├── KafkaParseConfig()
    │   └── KafkaValidateSecurity()
    ├── 创建 KafkaContext 并初始化原子计数器
    ├── 注册消息投递回调和日志回调
    ├── rd_kafka_new()
    ├── KafkaCreateTopic()（可选）
    ├── rd_kafka_topic_new()
    ├── 启动 KafkaPollThread
    └── 注册运行时统计指标
```

首先将 `KafkaContext` 设置为 Producer 的私有上下文，并注册消息投递回调：

```c
rd_kafka_conf_set_opaque(config, ctx);
rd_kafka_conf_set_dr_msg_cb(config, KafkaDeliveryReportCallback);
```

然后创建 Kafka Producer 和 Topic Handle。以下代码省略了错误处理：

```c
ctx->rk = rd_kafka_new(RD_KAFKA_PRODUCER, config, error, sizeof(error));

if (setup.auto_create && !KafkaCreateTopic(ctx->rk, &setup))
    goto error;

ctx->topic = rd_kafka_topic_new(ctx->rk, setup.topic, NULL);
```

这里需要区分两个操作：

- `rd_kafka_topic_new()` 创建的是本地 Topic Handle，供后续发送消息使用。
- `KafkaCreateTopic()` 通过 Kafka Admin API 的 `rd_kafka_CreateTopics()` 请求 Broker 创建 Topic。

默认情况下，`topic-auto-create` 为 `no`，需要提前准备好 Topic。设置为 `yes` 后，初始化时会显式请求创建 Topic，分区数量由 `topic-partitions` 指定，默认为 3。如果 Topic 已经存在，则不会修改原有分区数量；其他创建错误会导致初始化失败。

最后将初始化完成的上下文传递给 EVE 输出框架：

```c
*init_data = ctx;
```

后续调用 `KafkaWrite()` 时，就可以通过 `init_data` 获取对应的 Kafka 上下文。

## Kafka 输出的线程模型

`librdkafka` 支持多个线程并发调用 Producer，内部负责消息缓冲、批量发送、网络连接管理以及失败重试。

**每个 Kafka 输出实例只创建一个 Producer，同一个实例的所有工作线程共享该 Producer。** 如果配置了两个独立的 Kafka `eve-log` 实例，则各自拥有自己的 Producer、消息队列和 Poll 线程。

```mermaid
flowchart TD
    W1["Worker 1"] --> Write["KafkaWrite()"]
    W2["Worker 2"] --> Write
    WN["Worker N"] --> Write
    Write -->|"rd_kafka_produce()"| Queue["共享 Producer 的消息队列"]
    Queue --> IO["librdkafka 后台 I/O 线程"]
    IO <-->|"发送消息与接收应答"| Broker["Kafka Broker"]
    IO -->|"投递报告"| Poll["SCKafkaPoll 线程"]
    Poll -->|"rd_kafka_poll()"| Callback["KafkaDeliveryReportCallback()"]
```

由于不需要为每个工作线程单独创建 Producer 或者消息队列，因此 `KafkaThreadInit()` 不需要分配线程私有资源：

```c
static int KafkaThreadInit(
        const void *init_data, const ThreadId thread_id, void **thread_data)
{
    *thread_data = NULL;
    return 0;
}
```

无论 EVE 是否开启 `threaded` 配置，工作线程都通过 `init_data` 使用所属输出实例的 Producer。

## Kafka 消息发送

消息发送的核心实现在 `KafkaWrite()` 中：

```c
static int KafkaWrite(
        const char *buffer, const int buffer_len,
        const void *init_data, void *thread_data)
```

其中：

- `buffer`：已经完成序列化的 EVE JSON 数据。
- `buffer_len`：JSON 数据长度。
- `init_data`：初始化阶段创建的 Kafka 上下文。
- `thread_data`：线程私有数据，当前实现中为 `NULL`。

获取 Kafka 上下文并检查输入后，先增加接收事件数量以及待处理消息字节数，再调用 `rd_kafka_produce()` 提交消息：

```c
KafkaContext *ctx = (KafkaContext *)init_data;
if (unlikely(buffer == NULL || buffer_len <= 0))
    return -1;

SC_ATOMIC_ADD(ctx->received, 1);
SC_ATOMIC_ADD(ctx->pending_bytes, (uint64_t)buffer_len);

if (likely(rd_kafka_produce(ctx->topic, RD_KAFKA_PARTITION_UA,
                   RD_KAFKA_MSG_F_COPY, (void *)buffer,
                   (size_t)buffer_len, NULL, 0, NULL) == 0)) {
    return 0;
}
```

这里有几个比较重要的实现细节。

### 自动选择 Partition

使用 `RD_KAFKA_PARTITION_UA`，将 Partition 的选择交给 `librdkafka` 处理。

当前实现没有指定 Message Key，因此不保证具有相同 `flow_id` 的事件进入同一个 Partition。

### 消息内存管理

前面在 `JsonFlowLogger()` 中可以看到，Suricata 在生成下一条 EVE 日志时会通过 `MemBufferReset()` 复用当前的 Buffer。

Kafka 的消息发送是异步执行的。`KafkaWrite()` 返回时，`librdkafka` 的后台线程可能还没有发送这条消息。如果只保留原始 Buffer 的地址，下一条日志就可能覆盖尚未发送的数据。

因此，这里通过 `RD_KAFKA_MSG_F_COPY` 将 JSON 数据复制到 `librdkafka` 管理的内存中，后续由 `librdkafka` 负责释放。

### 非阻塞发送

提交消息时不使用 `RD_KAFKA_MSG_F_BLOCK`。当 Producer 队列已满时，工作线程不等待队列腾出空间，而是丢弃当前准备写入的消息，继续处理数据包。

如果 `rd_kafka_produce()` 立即返回错误，先回退本次增加的 `pending_bytes`，然后根据错误类型更新计数器：

```c
const rd_kafka_resp_err_t err = rd_kafka_last_error();
SC_ATOMIC_SUB(ctx->pending_bytes, (uint64_t)buffer_len);
const uint64_t previous = err == RD_KAFKA_RESP_ERR__QUEUE_FULL
        ? SC_ATOMIC_ADD(ctx->dropped_queue, 1)
        : SC_ATOMIC_ADD(ctx->dropped_produce, 1);
```

`dropped_queue` 记录队列满导致的丢弃，`dropped_produce` 记录其他立即提交错误。`previous` 用于判断是否首次发生该类错误，避免持续丢弃时为每条消息都打印警告。

这里有一个取舍：Kafka 积压不会让工作线程一直等待，但被拒绝的这条事件也不会由 EVE 自动补发。

## Kafka 消息投递回调

`rd_kafka_produce()` 返回成功，只代表消息成功提交到了 Producer 队列。最终投递结果通过 `KafkaDeliveryReportCallback()` 获取。

以下是回调中的统计逻辑，省略了失败日志的限频处理：

```c
static void KafkaDeliveryReportCallback(
        rd_kafka_t *rk, const rd_kafka_message_t *message, void *opaque)
{
    KafkaContext *ctx = opaque;
    SC_ATOMIC_SUB(ctx->pending_bytes, message->len);
    if (message->err) {
        SC_ATOMIC_ADD(ctx->failed, 1);
    } else {
        SC_ATOMIC_ADD(ctx->delivered, 1);
        SC_ATOMIC_ADD(ctx->bytes_sent, message->len);
    }
}
```

这里的 `opaque` 就是在初始化 Producer 时通过 `rd_kafka_conf_set_opaque()` 设置的 `KafkaContext`。

投递成功的含义取决于 `acks`。默认的 `acks: 1` 需要等待 Leader 确认；如果配置为 `acks: 0`，即使收到成功回调，也不能据此判断 Broker 已经接收了消息。

### 为什么需要独立的 Poll 线程

`librdkafka` 内部线程负责实际的网络通信，应用程序则通过 `rd_kafka_poll()` 处理异步事件和消息投递回调。

因此，在初始化阶段创建一个独立的 Poll 线程：

```c
#define KAFKA_POLL_TIMEOUT_MS 100

static void *KafkaPollThread(void *arg)
{
    KafkaContext *ctx = arg;
    SCSetThreadName("SCKafkaPoll");
    while (!SC_ATOMIC_GET(ctx->stopping))
        rd_kafka_poll(ctx->rk, KAFKA_POLL_TIMEOUT_MS);
    return NULL;
}
```

单次 `rd_kafka_poll()` 最多等待 100 毫秒，有事件到达时可以提前处理。这个等待发生在 `SCKafkaPoll` 线程中，数据包处理线程不需要执行消息投递回调。

### 为什么在发送消息之前增加计数器

消息投递回调和消息提交运行在不同线程中。Poll 线程可能在工作线程的 `rd_kafka_produce()` 返回之前就收到了投递报告。

假设一条消息的长度是 1024 字节，如果工作线程等到 `rd_kafka_produce()` 返回成功后才增加 `pending_bytes`，Poll 线程就有可能先从一个值为 0 的无符号计数器中减去 1024。

因此，`KafkaWrite()` 在提交消息之前增加 `received` 和 `pending_bytes`。如果提交失败，由工作线程回退待处理字节数；如果提交成功，则由投递回调扣减。两条路径只会执行其中一条。

## 接入 Suricata 统计系统

Suricata 提供了 `StatsRegisterGlobalCounter()` 接口，用于注册全局统计指标。Kafka 输出模块通过 `KafkaRegisterCounters()` 注册以下指标：

```c
StatsRegisterGlobalCounter("kafka.received", KafkaReceived);
StatsRegisterGlobalCounter("kafka.delivered", KafkaDelivered);
StatsRegisterGlobalCounter("kafka.failed", KafkaFailed);
StatsRegisterGlobalCounter("kafka.dropped_queue", KafkaDroppedQueue);
StatsRegisterGlobalCounter("kafka.dropped_produce", KafkaDroppedProduce);
StatsRegisterGlobalCounter("kafka.bytes_sent", KafkaBytesSent);
StatsRegisterGlobalCounter("kafka.queue_messages", KafkaQueueMessages);
StatsRegisterGlobalCounter("kafka.queue_bytes", KafkaQueueBytes);
```

| 指标                    | 说明                                      |
| ----------------------- | ----------------------------------------- |
| `kafka.received`        | 收到的 EVE 事件数量，包括随即被拒绝的事件 |
| `kafka.delivered`       | 投递成功数量                              |
| `kafka.failed`          | 异步投递失败数量                          |
| `kafka.dropped_queue`   | 队列已满导致的丢弃数量                    |
| `kafka.dropped_produce` | 其他立即提交失败数量                      |
| `kafka.bytes_sent`      | 成功投递的消息字节数                      |
| `kafka.queue_messages`  | 尚未获得最终投递结果的消息数量            |
| `kafka.queue_bytes`     | 尚未获得最终投递结果的消息字节数          |

`KafkaPending()` 通过以下方式计算待处理消息数量：

```text
queue_messages = received
               - delivered
               - failed
               - dropped_queue
               - dropped_produce
```

这里没有直接使用 `rd_kafka_outq_len()`，因为它返回的数量还可能包含其他等待处理的内部事件。通过记录每条消息的提交和投递结果，已经发出但尚未处理投递回调的消息也会统计在内。

全局统计接口的回调没有上下文参数，因此模块使用 `kafka_outputs` 链表维护所有 Kafka 输出实例。读取某个指标时，遍历该链表并汇总各个实例的计数。

## Kafka 资源释放

资源释放主要由 `KafkaDeinit()` 完成。EVE 停止所有写入线程后，先将当前实例从统计链表中移除，再通知 Poll 线程退出并等待它结束：

```c
TAILQ_REMOVE(&kafka_outputs, ctx, entries);
SC_ATOMIC_SET(ctx->stopping, 1);
const int rc = pthread_join(ctx->poll_thread, NULL);
if (rc != 0)
    FatalError("Kafka: cannot join poll thread: %s", strerror(rc));
```

接下来由 `rd_kafka_flush()` 接手剩余的投递回调处理，等待 Producer 中尚未发送完成的消息：

```c
#define KAFKA_FLUSH_TIMEOUT_MS 10000

const rd_kafka_resp_err_t err =
    rd_kafka_flush(ctx->rk, KAFKA_FLUSH_TIMEOUT_MS);
const uint64_t unconfirmed = KafkaPending(ctx);
```

这里的 10 秒是每个 Producer 整个队列的等待上限，并不是每条消息都等待 10 秒。

超过规定时间仍然没有获得投递结果的消息，在退出日志中单独统计为 `unconfirmed`。它与 `failed` 的区别是：`failed` 已经收到了明确的失败报告，而 `unconfirmed` 在退出时还无法确定最终结果。

输出该实例的最终统计信息后，按顺序释放 Topic Handle、Producer 和上下文：

```c
rd_kafka_topic_destroy(ctx->topic);
rd_kafka_destroy(ctx->rk);
SCFree(ctx);
```

## 增加 Kafka 编译选项

在 `configure.ac` 中增加 Kafka 编译选项：

```text
AC_ARG_ENABLE([kafka], AS_HELP_STRING([--enable-kafka], [Enable Kafka support]),
    [], [enable_kafka=no])
```

Kafka 功能默认关闭，通过以下参数开启：

```sh
./configure --enable-kafka
```

开启后，`configure` 会检查 `librdkafka` 的头文件版本以及链接可用性，要求 `librdkafka >= 2.3.0`。检查通过后定义 `HAVE_LIBRDKAFKA` 宏：

```text
AC_DEFINE([HAVE_LIBRDKAFKA], [1], [librdkafka available])
```

在 `src/output-eve-kafka.c` 中通过条件编译控制 Kafka 相关代码：

```c
#ifdef HAVE_LIBRDKAFKA
#include <librdkafka/rdkafka.h>

// Kafka 相关实现

#endif
```

同时在 `src/Makefile.am` 中将 `output-eve-kafka.h` 和 `output-eve-kafka.c` 分别添加到 `noinst_HEADERS` 和 `libsuricata_c_a_SOURCES` 中。

这样在不开启 Kafka 功能时，Suricata 仍然可以在不依赖 `librdkafka` 的情况下完成编译。

## 总结

Suricata 通过 `SCEveFileType` 将事件的生成和输出方式分开。要增加 Kafka 输出，只需要在 `Init` 中创建 Producer，在 `Write` 中提交已经序列化的 EVE 日志，并在 `Deinit` 中处理剩余消息和释放资源。

如果想对照源码阅读，可以按以下顺序查找：

| 阅读顺序 | 源码文件                  | 重点关注                                                                |
| -------- | ------------------------- | ----------------------------------------------------------------------- |
| 1        | `src/output-eve.h`        | `SCEveFileType` 的接口定义和生命周期                                    |
| 2        | `src/output-eve.c`        | `SCRegisterEveFileType()` 和 `SCEveFindFileType()`                      |
| 3        | `src/output-eve-syslog.c` | `SyslogInitialize()` 如何注册已有输出模块                               |
| 4        | `src/output-json.c`       | `OutputJsonRegister()`、`OutputJsonInitCtx()` 和 `LogFileTypePrepare()` |
| 5        | `src/output-json-flow.c`  | `JsonFlowLogger()` 如何生成一条 Flow 日志                               |
| 6        | `src/util-logopenfile.c`  | `LogFileWrite()` 如何调用输出模块的 `Write` 回调                        |
| 7        | `src/output-eve-kafka.c`  | Kafka 输出模块的完整实现                                                |
| 8        | `configure.ac`            | Kafka 编译选项及依赖检查                                                |
