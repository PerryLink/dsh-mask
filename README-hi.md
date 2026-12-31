# dsh-mask

[![npm](https://img.shields.io/npm/v/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![CI](https://img.shields.io/github/actions/workflow/status/PerryLink/dsh-mask/ci.yml?branch=main&label=CI&style=flat-square&labelColor=2B3245)](https://github.com/PerryLink/dsh-mask/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![dshfind](https://dshfind.com/api/badge/PerryLink/dsh-mask?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mask?ref=badge)

**मॉडल सीमा पर व्यक्तिगत डेटा को अनाम बनाएं — रिस्टोर तालिका को केवल अपने होस्ट पर सुरक्षित रखें।**
*DeepSeek Harness के लिए PII मास्किंग मिडलवेयर: मॉडल कॉल से पहले मुख्यभूमि चीन के फ़ोन और ID, ईमेल, बैंक कार्ड, कुंजियों और ऑप्ट-इन IP को रेजेक्स से मास्क करता है, और `/mask` व `mask_test` के साथ रिस्टोर तालिका को होस्ट-साइड रखता है।*

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (सत्यापित `v0.4.0-rc.1`) · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · कम्युनिटी प्लगइन, DeepSeek से संबद्ध नहीं · [简体中文](README.md) | [English](README-en.md) | [Español](README-es.md) | [Português](README-pt.md) | हिन्दी
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm कुल डाउनलोड: **17,088** (2026-08-17 से 2026-12-21, [आधिकारिक API](https://api.npmjs.org/downloads/point/2026-08-17:2026-12-21/dsh-mask); npm आधिकारिक गणना, CI/मिरर/बॉट सहित)
<!-- /automd:npm-downloads -->

```sh
dsh plugin --profile web add dsh-mask
```

![Real DSH Web UI screenshot showing dsh-mask Running in Plugins -> Installed](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## अवलोकन

`dsh-mask` DeepSeek Harness के लिए होस्ट-साइड PII मास्किंग मिडलवेयर है। संदेश मॉडल तक पहुँचने से पहले (`agent/pre-step`) — और वैकल्पिक रूप से टूल आउटपुट वापस भेजे जाने से पहले (`tools/post-execute`) — यह फ़ोन, ईमेल, पहचान पत्र, बैंक कार्ड, API कुंजियों और ऑप्ट-इन IP को `<PHONE_1>` जैसे उत्क्रमणीय प्लेसहोल्डर में बदल देता है। सादा टेक्स्ट केवल होस्ट मेमोरी और नियंत्रित `dsh_mask` स्टोरेज डोमेन में रहता है और कभी सत्र लॉग में नहीं जाता। शुद्ध रेजेक्स, शून्य रनटाइम निर्भरताएँ, शून्य नेटवर्क कॉल।

## त्वरित शुरुआत

### 1. प्लगइन इंस्टॉल करें

```sh
dsh plugin --profile web add dsh-mask
```

### 2. संस्थाएँ और दायरा कॉन्फ़िगर करें (वैकल्पिक)

सीधे काम करता है; IP शामिल करने या टूल आउटपुट भी मास्क करने के लिए:

```yaml
- insert:
    - id: mask
      name: dsh-mask
      config:
        entities: [phone, email, id-card, bank-card, key, ip]
        scope: [messages, tools]
```

### 3. गणनाएँ जांचें और स्पष्ट रूप से रिस्टोर करें

```text
> /mask status
> /mask restore <PHONE_1>
```

रिस्टोर किया गया सादा टेक्स्ट डिस्क पर `0600` फ़ाइल में लिखा जाता है; कमांड आउटपुट और सत्र लॉग में केवल फ़ाइल पथ और प्लेसहोल्डर नाम दिखाई देते हैं।

## मुख्य क्षमताएँ

- **मॉडल-सीमा मास्किंग**: `agent/pre-step` (और वैकल्पिक रूप से `tools/post-execute`) को इंटरसेप्ट करता है ताकि केवल प्लेसहोल्डर टेक्स्ट ही सहेजा या LLM को भेजा जाए।
- **होस्ट-साइड नियंत्रित रिस्टोर तालिका**: `placeholder → plaintext` मैपिंग को मेमोरी और `dsh_mask` स्टोरेज डोमेन (`maxRestoreEntriesPerSession` व `maxSessions` से सीमित) में संग्रहीत करता है; `mask/applied` ऑडिट इवेंट केवल गणनाएँ और इकाई प्रकार लॉग करते हैं।
- **सुरक्षित फ़ाइल डिलीवरी**: `/mask restore <text>` अनमैप किए गए सादे टेक्स्ट को `0700` निर्देशिका के भीतर प्रति-सत्र एकल `0600` फ़ाइल में लिखता है, जिससे सादा टेक्स्ट चैट ट्रांसक्रिप्ट से बाहर रहता है।
- **पुनरुत्पादनीय रेजेक्स बेंचमार्क**: `benchmark/RESULTS.md` (108 सिंथेटिक नमूने; phone/email/id-card/bank-card/key पर F1 `1.000` और ऑप्ट-इन IP पर `0.833`) शामिल है, जिसे `node benchmark/run.mjs` से पुनरुत्पादित किया जा सकता है।

## यह कैसे काम करता है

![dsh-mask data flow: user messages masked at agent/pre-step, model sees placeholders only, /mask restore writes 0600 controlled file](docs/assets/dsh-mask-flow-v4-light.svg)

1. आने वाले संदेशों या टूल आउटपुट को रेजेक्स इंजन द्वारा स्कैन किया जाता है; मिलान को प्रति-सत्र प्लेसहोल्डर से बदला जाता है और होस्ट-साइड रिस्टोर तालिका में दर्ज किया जाता है।
2. केवल मास्क किया गया टेक्स्ट मॉडल अनुरोधों और स्थायी सत्र लॉग में प्रवेश करता है; `mask/applied` प्रतिस्थापन संख्या और इकाई वितरण दर्ज करता है।
3. स्पष्ट `/mask restore <text>` वर्तमान सत्र तालिका से प्लेसहोल्डर हल करके स्थानीय `0600` फ़ाइल में लिखता है और केवल पथ लौटाता है। विवरण के लिए [ARCHITECTURE.md](ARCHITECTURE.md) देखें।

## कमांड, टूल और UI

| सतह | प्रकार | सादा टेक्स्ट दिखाता है? | उद्देश्य |
|---|---|---|---|
| `/mask status` | स्लैश कमांड | कभी नहीं | सक्षम स्थिति, कुल प्रतिस्थापन और इकाई वितरण दिखाएं |
| `/mask on` / `/mask off` | स्लैश कमांड | कभी नहीं | केवल वर्तमान सत्र के लिए रनटाइम पर मास्किंग टॉगल करें |
| `/mask restore <text>` | स्लैश कमांड | केवल `0600` फ़ाइल | प्लेसहोल्डर को नियंत्रित प्रति-सत्र फ़ाइल में अनमैप करें और उसका पथ लौटाएं |
| `mask_test` | मॉडल टूल | कभी नहीं | किसी स्निपेट पर ड्राई-रन मास्किंग करें और प्लेसहोल्डर आउटपुट व गणना लौटाएं |

## कॉन्फ़िगरेशन

नीचे दी गई तालिका 6 सबसे सामान्य सेटिंग्स सूचीबद्ध करती है। सभी 11 कुंजियों और डिफ़ॉल्ट मानों के लिए [docs/configuration.md](docs/configuration.md) देखें।

| कुंजी | डिफ़ॉल्ट | विवरण |
|---|---|---|
| `enabled` | `true` | मुख्य टॉगल; `false` लिसनर, `/mask`, और `mask_test` अनलोड करता है |
| `mode` | `'regex'` | पहचान मोड; केवल `regex` लागू है (`regex+ner` लोड पर स्पष्ट विफल होता है) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | मास्क करने के लिए PII इकाई प्रकार (`ip` एक ऑप्ट-इन रेजेक्स इकाई है) |
| `scope` | `['messages']` | मास्किंग दायरा: `messages` (`agent/pre-step`) और/या `tools` (`tools/post-execute`) |
| `persistRestoreTable` | `true` | रिस्टोर तालिका को नियंत्रित `dsh_mask` स्टोरेज डोमेन में सहेजें (`false` = केवल मेमोरी) |
| `restoreDir` | `''` | `/mask restore` फ़ाइलों की निर्देशिका; खाली होने पर `os.tmpdir()/dsh-mask-restore` (`0700` dir, `0600` फ़ाइल) |

## सुरक्षा सीमाएँ, अनुमतियाँ और ज्ञात सीमाएँ

- **केवल स्थानीय, शून्य नेटवर्क**: `network:none`, `credentials:none`, `filesystem:read/write`, `storage-domain:read/write`, और `session-log:read` घोषित करता है। देखें [SECURITY.md](SECURITY.md)।
- **रेजेक्स दायरा**: `phone` और `id-card` पैटर्न आकार मिलान का उपयोग करके मुख्यभूमि चीन के प्रारूपों को लक्षित करते हैं (कोई चेकसम सत्यापन नहीं)। बाहरी NER बंडल नहीं है, इसलिए फ्री-टेक्स्ट `person` और `address` इकाइयाँ मेल नहीं खातीं।
- **बेयर प्रोफ़ाइल फ़ॉलबैक**: बिना `storageDomain` के भी मास्किंग सामान्य रूप से चलती है, जबकि रिस्टोर तालिका एक बार दिखाई देने वाली चेतावनी के साथ इन-मेमोरी स्टोरेज पर फ़ॉलबैक करती है।
- **पास-थ्रू हुक्स**: सभी साझा इवेंट लिसनर अन्य प्लगइन को रोके बिना `next()` के जरिए आगे बढ़ाते हैं।

## संगतता

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`।
- **Node.js**: `>=24.9.0 <25 || >=26.13.1`।
- **Cordis / Schemastery**: `@deepseek-ai/cordis ^4.0.5 || ~4.2.0-alpha.3`, `@deepseek-ai/schemastery ^3.18.5 || ~3.20.0-alpha.3`।
- Cordis 4.3.0 पर प्लगइन संदेशों या टूल के नतीजों को मास्क करने के बाद `Fiber.task` कॉलबैक से रिस्टोर टेबल में लिखने की प्रक्रिया को ट्रैक करता है। इस विधि के बिना पुराने संस्करणों में भी डेटा असिंक्रोनस रूप से लिखा जाता है।
- **शुद्ध ESM**: शून्य बिल्ड चरण और शून्य नेटिव ऐडऑन; Linux, macOS, और Windows पर चलता है।

## एक्सटेंशन और उन्नत उपयोग

- **टूल आउटपुट मास्क करें**: स्थानीय लॉग रीडर, डेटाबेस क्वेरी या बाहरी API द्वारा लौटाए गए PII को मॉडल को वापस भेजने से पहले संपादित करने के लिए `scope: [messages, tools]` सेट करें।
- **केवल-मेमोरी मोड**: उच्च-संवेदनशीलता सत्रों के लिए `persistRestoreTable: false` सेट करें ताकि प्रक्रिया समाप्त होते ही मैपिंग तुरंत मिट जाएं।
- **बेंचमार्क चलाएं**: सभी इकाई प्रकारों में प्रिसिजन, रिकॉल और F1 स्कोर पुनरुत्पादित करने के लिए स्थानीय रूप से `node benchmark/run.mjs` चलाएं।

## सामान्य प्रश्न (FAQ)

**सादा टेक्स्ट कहाँ संग्रहीत होता है, और क्या यह सत्र लॉग में लीक हो सकता है?**
रिस्टोर तालिका केवल होस्ट मेमोरी और (`persistRestoreTable: true` होने पर) नियंत्रित `dsh_mask` स्टोरेज डोमेन में रहती है — कभी सत्र लॉग में नहीं। डिस्क पर लिखी जाने वाली एकमात्र सादा-टेक्स्ट फ़ाइल स्पष्ट रूप से `/mask restore` द्वारा मोड `0600` के साथ बनाई जाती है।

**क्या यह फ्री-टेक्स्ट में व्यक्ति के नाम या पते पहचानता है?**
नहीं। संरचित PII (फ़ोन, ईमेल, ID/बैंक कार्ड, कुंजियाँ, ऑप्ट-इन IP) के लिए केवल `regex` मोड लागू है; `mode: 'regex+ner'` आरक्षित है और स्टार्टअप पर स्पष्ट विफल होता है।

**क्या यह अन्य DSH प्लगइन के साथ टकराएगा?**
नहीं। कमांड और टूल नेमस्पेस्ड हैं, कोई क्लाइंट स्लॉट या `webServer` रूट पंजीकृत नहीं है, और साझा इवेंट हुक हमेशा `next()` से गुजरते हैं।

## पारिस्थितिकी तंत्र और अंतर-संचालनीयता

- **[dsh-observe](https://github.com/PerryLink/dsh-observe)** के साथ जोड़ें: `dsh-mask` मॉडल सीमा पर PII को अनाम बनाता है जबकि `dsh-observe` बाहरी OTLP/Langfuse निर्यात से पहले क्रेडेंशियल संपादन लागू करता है।
- **[dsh-permission-rules](https://github.com/PerryLink/dsh-permission-rules)** के साथ जोड़ें: नियमों से संवेदनशील फ़ाइल पहुंच नियंत्रित करें और मास्किंग से संदेश/टूल आउटपुट सुरक्षित रखें।
- सभी 99 PerryLink DSH प्लगइन के पूर्ण कैटलॉग के लिए [docs/family.md](docs/family.md) देखें।

## विकास और लाइसेंस

```sh
pnpm install
pnpm run check
```

देखें [CHANGELOG.md](CHANGELOG.md), [ARCHITECTURE.md](ARCHITECTURE.md), और [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)। [Apache-2.0](LICENSE) के तहत लाइसेंस प्राप्त।

<!-- automd:footer -->
<!-- /automd:footer -->
