//! The files that can be downloaded, pinned to one revision of Telegram's
//! official model repository. A file whose size or SHA-256 differs is rejected.

/// <https://huggingface.co/TelegramMessenger/TinyASR>
pub const REVISION: &str = "0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239";
pub const REPOSITORY: &str = "https://huggingface.co/TelegramMessenger/TinyASR";

/// A gzipped file under `models/` in the repository.
#[derive(Debug, PartialEq, Eq)]
pub struct ModelFile {
    pub name: &'static str,
    pub sha256: &'static str,
    /// Download size.
    pub bytes: u64,
}

impl ModelFile {
    /// The name on disk, after unpacking.
    pub fn unpacked_name(&self) -> &'static str {
        self.name.strip_suffix(".gz").unwrap_or(self.name)
    }
}

/// Voice activity detection, needed by every language.
pub const VAD: ModelFile = ModelFile {
    name: "silero_vad.onnx.gz",
    sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    bytes: 1936861,
};

const PACK_AM: ModelFile = ModelFile {
    name: "am.tzf.gz",
    sha256: "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827",
    bytes: 36730123,
};
const PACK_AR: ModelFile = ModelFile {
    name: "ar.tzf.gz",
    sha256: "ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3",
    bytes: 31288180,
};
const PACK_BE: ModelFile = ModelFile {
    name: "be.tzf.gz",
    sha256: "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744",
    bytes: 36771925,
};
const PACK_BG_SR_HR_BS_SL_MK: ModelFile = ModelFile {
    name: "bg-sr-hr-bs-sl-mk.tzf.gz",
    sha256: "5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189",
    bytes: 36792910,
};
const PACK_BN: ModelFile = ModelFile {
    name: "bn.tzf.gz",
    sha256: "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791",
    bytes: 35834382,
};
const PACK_EL: ModelFile = ModelFile {
    name: "el.tzf.gz",
    sha256: "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361",
    bytes: 35845004,
};
const PACK_EN_ES_IT_PT: ModelFile = ModelFile {
    name: "en-es-it-pt.tzf.gz",
    sha256: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
    bytes: 32201841,
};
const PACK_EN_KM: ModelFile = ModelFile {
    name: "en-km.tzf.gz",
    sha256: "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590",
    bytes: 30127841,
};
const PACK_EN_RU_UK: ModelFile = ModelFile {
    name: "en-ru-uk.tzf.gz",
    sha256: "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
    bytes: 33400935,
};
const PACK_FA: ModelFile = ModelFile {
    name: "fa.tzf.gz",
    sha256: "88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f",
    bytes: 35815690,
};
const PACK_FR_DE: ModelFile = ModelFile {
    name: "fr-de.tzf.gz",
    sha256: "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226",
    bytes: 32274593,
};
const PACK_GU_BN_PA_SI_OR_AS: ModelFile = ModelFile {
    name: "gu-bn-pa-si-or-as.tzf.gz",
    sha256: "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d",
    bytes: 38290793,
};
const PACK_HE: ModelFile = ModelFile {
    name: "he.tzf.gz",
    sha256: "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365",
    bytes: 37799563,
};
const PACK_HI_MR_UR: ModelFile = ModelFile {
    name: "hi-mr-ur.tzf.gz",
    sha256: "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed",
    bytes: 31845582,
};
const PACK_HU_FI_ET: ModelFile = ModelFile {
    name: "hu-fi-et.tzf.gz",
    sha256: "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353",
    bytes: 37774766,
};
const PACK_ID_MS: ModelFile = ModelFile {
    name: "id-ms.tzf.gz",
    sha256: "5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac",
    bytes: 31307736,
};
const PACK_JA: ModelFile = ModelFile {
    name: "ja.tzf.gz",
    sha256: "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7",
    bytes: 38764152,
};
const PACK_KA_HY: ModelFile = ModelFile {
    name: "ka-hy.tzf.gz",
    sha256: "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b",
    bytes: 36813389,
};
const PACK_KK_KY: ModelFile = ModelFile {
    name: "kk-ky.tzf.gz",
    sha256: "9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12",
    bytes: 37766858,
};
const PACK_KO: ModelFile = ModelFile {
    name: "ko.tzf.gz",
    sha256: "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0",
    bytes: 37771646,
};
const PACK_KU: ModelFile = ModelFile {
    name: "ku.tzf.gz",
    sha256: "142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8",
    bytes: 36787158,
};
const PACK_LT_LV: ModelFile = ModelFile {
    name: "lt-lv.tzf.gz",
    sha256: "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991",
    bytes: 36807639,
};
const PACK_MN: ModelFile = ModelFile {
    name: "mn.tzf.gz",
    sha256: "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295",
    bytes: 36715471,
};
const PACK_MY: ModelFile = ModelFile {
    name: "my.tzf.gz",
    sha256: "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce",
    bytes: 35838550,
};
const PACK_NL_SV_NO_DA_IS_AF: ModelFile = ModelFile {
    name: "nl-sv-no-da-is-af.tzf.gz",
    sha256: "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234",
    bytes: 38278216,
};
const PACK_PL_CS_SK: ModelFile = ModelFile {
    name: "pl-cs-sk.tzf.gz",
    sha256: "66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd",
    bytes: 31813763,
};
const PACK_RO_SQ: ModelFile = ModelFile {
    name: "ro-sq.tzf.gz",
    sha256: "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91",
    bytes: 36809390,
};
const PACK_TA_TE_KN_ML: ModelFile = ModelFile {
    name: "ta-te-kn-ml.tzf.gz",
    sha256: "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853",
    bytes: 38749394,
};
const PACK_TG: ModelFile = ModelFile {
    name: "tg.tzf.gz",
    sha256: "362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69",
    bytes: 36742394,
};
const PACK_TH_LO: ModelFile = ModelFile {
    name: "th-lo.tzf.gz",
    sha256: "0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8",
    bytes: 36804870,
};
const PACK_TK: ModelFile = ModelFile {
    name: "tk.tzf.gz",
    sha256: "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967",
    bytes: 36778359,
};
const PACK_TR_AZ: ModelFile = ModelFile {
    name: "tr-az.tzf.gz",
    sha256: "8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78",
    bytes: 31313496,
};
const PACK_TT_BA: ModelFile = ModelFile {
    name: "tt-ba.tzf.gz",
    sha256: "3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052",
    bytes: 37754681,
};
const PACK_UZ: ModelFile = ModelFile {
    name: "uz.tzf.gz",
    sha256: "28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546",
    bytes: 34192838,
};
const PACK_VI: ModelFile = ModelFile {
    name: "vi.tzf.gz",
    sha256: "57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe",
    bytes: 36794068,
};
const PACK_YUE: ModelFile = ModelFile {
    name: "yue.tzf.gz",
    sha256: "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e",
    bytes: 39728127,
};
const PACK_ZH: ModelFile = ModelFile {
    name: "zh.tzf.gz",
    sha256: "533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59",
    bytes: 37248428,
};

/// One recognition language per entry; several share a file.
pub const LANGUAGES: &[(&str, &ModelFile)] = &[
    ("af", &PACK_NL_SV_NO_DA_IS_AF),
    ("am", &PACK_AM),
    ("ar", &PACK_AR),
    ("as", &PACK_GU_BN_PA_SI_OR_AS),
    ("az", &PACK_TR_AZ),
    ("ba", &PACK_TT_BA),
    ("be", &PACK_BE),
    ("bg", &PACK_BG_SR_HR_BS_SL_MK),
    ("bn", &PACK_BN),
    ("bs", &PACK_BG_SR_HR_BS_SL_MK),
    ("cs", &PACK_PL_CS_SK),
    ("da", &PACK_NL_SV_NO_DA_IS_AF),
    ("de", &PACK_FR_DE),
    ("el", &PACK_EL),
    ("en", &PACK_EN_RU_UK),
    ("es", &PACK_EN_ES_IT_PT),
    ("et", &PACK_HU_FI_ET),
    ("fa", &PACK_FA),
    ("fi", &PACK_HU_FI_ET),
    ("fr", &PACK_FR_DE),
    ("gu", &PACK_GU_BN_PA_SI_OR_AS),
    ("he", &PACK_HE),
    ("hi", &PACK_HI_MR_UR),
    ("hr", &PACK_BG_SR_HR_BS_SL_MK),
    ("hu", &PACK_HU_FI_ET),
    ("hy", &PACK_KA_HY),
    ("id", &PACK_ID_MS),
    ("is", &PACK_NL_SV_NO_DA_IS_AF),
    ("it", &PACK_EN_ES_IT_PT),
    ("ja", &PACK_JA),
    ("ka", &PACK_KA_HY),
    ("kk", &PACK_KK_KY),
    ("km", &PACK_EN_KM),
    ("kn", &PACK_TA_TE_KN_ML),
    ("ko", &PACK_KO),
    ("ku-Kurmanji", &PACK_KU),
    ("ku-Sorani", &PACK_KU),
    ("ky", &PACK_KK_KY),
    ("lo", &PACK_TH_LO),
    ("lt", &PACK_LT_LV),
    ("lv", &PACK_LT_LV),
    ("mk", &PACK_BG_SR_HR_BS_SL_MK),
    ("ml", &PACK_TA_TE_KN_ML),
    ("mn", &PACK_MN),
    ("mr", &PACK_HI_MR_UR),
    ("ms", &PACK_ID_MS),
    ("my", &PACK_MY),
    ("nl", &PACK_NL_SV_NO_DA_IS_AF),
    ("no", &PACK_NL_SV_NO_DA_IS_AF),
    ("or", &PACK_GU_BN_PA_SI_OR_AS),
    ("pa", &PACK_GU_BN_PA_SI_OR_AS),
    ("pl", &PACK_PL_CS_SK),
    ("pt", &PACK_EN_ES_IT_PT),
    ("ro", &PACK_RO_SQ),
    ("ru", &PACK_EN_RU_UK),
    ("si", &PACK_GU_BN_PA_SI_OR_AS),
    ("sk", &PACK_PL_CS_SK),
    ("sl", &PACK_BG_SR_HR_BS_SL_MK),
    ("sq", &PACK_RO_SQ),
    ("sr", &PACK_BG_SR_HR_BS_SL_MK),
    ("sv", &PACK_NL_SV_NO_DA_IS_AF),
    ("ta", &PACK_TA_TE_KN_ML),
    ("te", &PACK_TA_TE_KN_ML),
    ("tg", &PACK_TG),
    ("th", &PACK_TH_LO),
    ("tk", &PACK_TK),
    ("tr", &PACK_TR_AZ),
    ("tt", &PACK_TT_BA),
    ("uk", &PACK_EN_RU_UK),
    ("ur", &PACK_HI_MR_UR),
    ("uz", &PACK_UZ),
    ("vi", &PACK_VI),
    ("yue", &PACK_YUE),
    ("zh-Hans", &PACK_ZH),
    ("zh-Hant", &PACK_ZH),
];

/// The model file that recognizes `language`, or `None` for an unknown code.
pub fn pack_for(language: &str) -> Option<&'static ModelFile> {
    LANGUAGES
        .iter()
        .find(|(code, _)| *code == language)
        .map(|(_, pack)| *pack)
}
