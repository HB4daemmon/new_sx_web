// 由 scripts/v5-content.mjs 从 content/v5 生成，勿手改（改 content/v5/*.json 后运行 npm run v5:content）。
import type { LevelFile } from './levelfile.js';

export interface ContentChapter { id: number; name: string; levels: LevelFile[] }

export const CONTENT_CHAPTERS: ContentChapter[] = [
 {
  "id": 1,
  "name": "第一章·下山",
  "levels": [
   {
    "id": "c1-01",
    "chapter": 1,
    "index": 1,
    "name": "山门初掷",
    "teach": "坠崖",
    "hint": "葫芦炸开鸦群，把它们送出崖口。",
    "objective": {
     "type": "fall",
     "n": 3
    },
    "gate": 10,
    "turnLimit": 12,
    "slip": 16,
    "terrain": {
     "walls": {
      "L": [
       [
        4,
        8
       ]
      ],
      "R": [
       [
        4,
        8
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "crow",
      "x": 82,
      "y": 262
     },
     {
      "kind": "crow",
      "x": 120,
      "y": 280
     },
     {
      "kind": "crow",
      "x": 158,
      "y": 298
     },
     {
      "kind": "crow",
      "x": 235,
      "y": 298
     },
     {
      "kind": "crow",
      "x": 273,
      "y": 280
     },
     {
      "kind": "crow",
      "x": 311,
      "y": 262
     },
     {
      "kind": "fox",
      "x": 196,
      "y": 190
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "crow",
         "c": 0
        },
        {
         "kind": "crow",
         "c": 7
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "fox",
         "c": 5
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "crow",
         "c": 0
        },
        {
         "kind": "crow",
         "c": 7
        },
        {
         "kind": "crow",
         "c": 3
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "fox",
         "c": 6
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "crow",
         "c": 0
        },
        {
         "kind": "crow",
         "c": 7
        }
       ]
      },
      {
       "turn": 6,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      }
     ]
    },
    "items": [
     "gourd"
    ],
    "firstItem": "gourd",
    "loadout": {
     "fixed": [
      "gourd"
     ]
    },
    "target": {
     "nearest": [
      0.9,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1010,
    "stars": {
     "by": "throwsLeft",
     "two": 10,
     "three": 11,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-02",
    "chapter": 1,
    "index": 2,
    "name": "飞剑穿林",
    "teach": "穿透",
    "hint": "飞剑一路穿过，排成一线的蝙蝠一剑全落。",
    "objective": {
     "type": "protect"
    },
    "gate": 6,
    "turnLimit": 9,
    "terrain": {
     "walls": {
      "L": [
       [
        5,
        8
       ]
      ],
      "R": [
       [
        5,
        8
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "crow",
      "c": 3.5,
      "r": 6
     },
     {
      "kind": "crow",
      "c": 3.5,
      "r": 4.8
     },
     {
      "kind": "crow",
      "c": 3.5,
      "r": 3.6
     },
     {
      "kind": "crow",
      "c": 2.3,
      "r": 6.4
     },
     {
      "kind": "crow",
      "c": 1.9,
      "r": 5.2
     },
     {
      "kind": "crow",
      "c": 1.5,
      "r": 4
     },
     {
      "kind": "crow",
      "c": 4.7,
      "r": 6.4
     },
     {
      "kind": "crow",
      "c": 5.1,
      "r": 5.2
     },
     {
      "kind": "crow",
      "c": 5.5,
      "r": 4
     }
    ],
    "spawn": {
     "gen": {
      "rate": 1,
      "base": 2,
      "growEvery": 4,
      "maxRow": 4,
      "weights": [
       {
        "kind": "crow",
        "w": 4
       },
       {
        "kind": "bat",
        "w": 1
       },
       {
        "kind": "fox",
        "w": 1,
        "from": 3
       }
      ]
     }
    },
    "items": [
     "sword"
    ],
    "loadout": {
     "fixed": [
      "sword"
     ]
    },
    "target": {
     "nearest": [
      0.9,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "prefill": 2,
    "seed": 1020,
    "stars": {
     "by": "gate",
     "two": 5,
     "three": 6,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-03",
    "chapter": 1,
    "index": 3,
    "name": "借鸦撞傀",
    "teach": "借妖撞",
    "hint": "石傀推不动，就把鸦炸过去撞它。",
    "objective": {
     "type": "protect"
    },
    "gate": 8,
    "turnLimit": 8,
    "terrain": {
     "walls": {
      "L": [
       [
        3,
        7
       ]
      ],
      "R": [
       [
        3,
        7
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "golem",
      "c": 2,
      "r": 3
     },
     {
      "kind": "golem",
      "c": 5,
      "r": 3
     },
     {
      "kind": "crow",
      "c": 1.6,
      "r": 5.2
     },
     {
      "kind": "crow",
      "c": 2.4,
      "r": 5.4
     },
     {
      "kind": "crow",
      "c": 4.6,
      "r": 5.4
     },
     {
      "kind": "crow",
      "c": 5.4,
      "r": 5.2
     },
     {
      "kind": "crow",
      "c": 3.5,
      "r": 6.2
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "crow",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 3
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "golem",
         "c": 4
        },
        {
         "kind": "crow",
         "c": 2
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 5
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "crow",
         "c": 3
        },
        {
         "kind": "fox",
         "c": 4
        }
       ]
      }
     ],
     "gen": {
      "rate": 1,
      "base": 2,
      "growEvery": 4,
      "maxRow": 4,
      "weights": [
       {
        "kind": "crow",
        "w": 3
       },
       {
        "kind": "fox",
        "w": 2
       }
      ]
     }
    },
    "items": [
     "gourd",
     "sword"
    ],
    "firstItem": "gourd",
    "loadout": {
     "fixed": [
      "gourd",
      "sword"
     ]
    },
    "target": {
     "nearest": [
      0.85,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "prefill": 2,
    "seed": 1030,
    "stars": {
     "by": "gate",
     "two": 7,
     "three": 8,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-04",
    "chapter": 1,
    "index": 4,
    "name": "开山破壁",
    "teach": "破壁",
    "hint": "岩壁完好就没有崖口——开山斧砸塌一段，再用镇岳印把妖平推下去。",
    "objective": {
     "type": "fall",
     "n": 3
    },
    "gate": 10,
    "turnLimit": 10,
    "terrain": {
     "walls": {
      "L": [],
      "R": [],
      "weak": [
       {
        "side": "L",
        "r0": 5,
        "r1": 6,
        "hp": 1
       },
       {
        "side": "R",
        "r0": 5,
        "r1": 6,
        "hp": 1
       }
      ]
     }
    },
    "initial": [
     {
      "kind": "crow",
      "c": 0.6,
      "r": 5.5
     },
     {
      "kind": "crow",
      "c": 1.4,
      "r": 4.8
     },
     {
      "kind": "crow",
      "c": 6.4,
      "r": 5.5
     },
     {
      "kind": "crow",
      "c": 5.6,
      "r": 4.8
     },
     {
      "kind": "fox",
      "c": 3.5,
      "r": 3
     },
     {
      "kind": "crow",
      "c": 2.5,
      "r": 3.5
     },
     {
      "kind": "crow",
      "c": 4.5,
      "r": 3.5
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "crow",
         "c": 0
        },
        {
         "kind": "crow",
         "c": 7
        },
        {
         "kind": "fox",
         "c": 3
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "crow",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        },
        {
         "kind": "fox",
         "c": 4
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "crow",
         "c": 0
        },
        {
         "kind": "crow",
         "c": 7
        }
       ]
      }
     ]
    },
    "items": [
     "axe",
     "seal"
    ],
    "firstItem": "axe",
    "loadout": {
     "fixed": [
      "axe",
      "seal"
     ]
    },
    "target": {
     "nearest": [
      0.8,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1040,
    "stars": {
     "by": "throwsLeft",
     "two": 5,
     "three": 7,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-05",
    "chapter": 1,
    "index": 5,
    "name": "落星开洞",
    "teach": "开洞",
    "hint": "落星锥钻穿桥面，妖走进或被炸进空洞就掉下去。",
    "objective": {
     "type": "protect"
    },
    "gate": 6,
    "turnLimit": 9,
    "terrain": {
     "walls": {
      "L": [
       [
        9,
        11
       ]
      ],
      "R": [
       [
        9,
        11
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "crow",
      "c": 2.5,
      "r": 4
     },
     {
      "kind": "crow",
      "c": 3.5,
      "r": 4.3
     },
     {
      "kind": "crow",
      "c": 4.5,
      "r": 4
     },
     {
      "kind": "fox",
      "c": 3.5,
      "r": 2.5
     },
     {
      "kind": "crow",
      "c": 1,
      "r": 2.5
     },
     {
      "kind": "crow",
      "c": 6,
      "r": 2.5
     },
     {
      "kind": "golem",
      "c": 3.5,
      "r": 1
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "crow",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "crow",
         "c": 3
        },
        {
         "kind": "crow",
         "c": 4
        },
        {
         "kind": "fox",
         "c": 1
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "golem",
         "c": 3
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 4
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      },
      {
       "turn": 6,
       "mons": [
        {
         "kind": "crow",
         "c": 3
        },
        {
         "kind": "crow",
         "c": 4
        }
       ]
      }
     ],
     "gen": {
      "rate": 1,
      "base": 3,
      "growEvery": 4,
      "maxRow": 5,
      "weights": [
       {
        "kind": "crow",
        "w": 3
       },
       {
        "kind": "fox",
        "w": 2
       },
       {
        "kind": "golem",
        "w": 0.6
       }
      ]
     }
    },
    "items": [
     "cone",
     "gourd"
    ],
    "firstItem": "cone",
    "loadout": {
     "fixed": [
      "cone",
      "gourd"
     ]
    },
    "target": {
     "nearest": [
      0.75,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "prefill": 3,
    "seed": 1050,
    "stars": {
     "by": "gate",
     "two": 3,
     "three": 4,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-06",
    "chapter": 1,
    "index": 6,
    "name": "火海荆棘",
    "teach": "持续伤害",
    "hint": "火海与荆棘留在桥上，快腿的狐狸跑过也要掉血。",
    "objective": {
     "type": "protect"
    },
    "gate": 6,
    "turnLimit": 10,
    "terrain": {
     "walls": {
      "L": [
       [
        4,
        6
       ]
      ],
      "R": [
       [
        7,
        9
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "fox",
      "c": 1.5,
      "r": 3
     },
     {
      "kind": "fox",
      "c": 5.5,
      "r": 3
     },
     {
      "kind": "fox",
      "c": 3.5,
      "r": 1.5
     },
     {
      "kind": "crow",
      "c": 2.5,
      "r": 4.5
     },
     {
      "kind": "crow",
      "c": 4.5,
      "r": 4.5
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "fox",
         "c": 4
        },
        {
         "kind": "fox",
         "c": 6
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "fox",
         "c": 3
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "fox",
         "c": 5
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "fox",
         "c": 1
        },
        {
         "kind": "crow",
         "c": 4
        },
        {
         "kind": "fox",
         "c": 6
        }
       ]
      },
      {
       "turn": 6,
       "mons": [
        {
         "kind": "fox",
         "c": 3
        },
        {
         "kind": "fox",
         "c": 5
        }
       ]
      },
      {
       "turn": 7,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 4
        }
       ]
      }
     ],
     "gen": {
      "rate": 1,
      "base": 3,
      "growEvery": 4,
      "maxRow": 5,
      "weights": [
       {
        "kind": "fox",
        "w": 3
       },
       {
        "kind": "crow",
        "w": 2
       }
      ]
     }
    },
    "items": [
     "thorn",
     "gourd"
    ],
    "firstItem": "thorn",
    "loadout": {
     "fixed": [
      "thorn",
      "gourd"
     ]
    },
    "target": {
     "nearest": [
      0.7,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "prefill": 3,
    "seed": 1060,
    "stars": {
     "by": "gate",
     "two": 2,
     "three": 3,
     "basis": "三星=看线中位（抬到下限），二星=瞄最近中位"
    }
   },
   {
    "id": "c1-07",
    "chapter": 1,
    "index": 7,
    "name": "铜钟镇道",
    "teach": "障碍",
    "hint": "立一口铜钟逼妖绕路；妖撞钟，钟鸣震退四周。",
    "objective": {
     "type": "protect"
    },
    "gate": 6,
    "turnLimit": 10,
    "terrain": {
     "walls": {
      "L": [
       [
        5,
        8
       ]
      ],
      "R": [
       [
        5,
        8
       ]
      ]
     },
     "props": [
      {
       "kind": "rock",
       "c": 1,
       "r": 8
      },
      {
       "kind": "rock",
       "c": 6,
       "r": 8
      }
     ]
    },
    "initial": [
     {
      "kind": "fox",
      "c": 2.5,
      "r": 3
     },
     {
      "kind": "fox",
      "c": 4.5,
      "r": 3
     },
     {
      "kind": "crow",
      "c": 1.5,
      "r": 4.5
     },
     {
      "kind": "crow",
      "c": 3.5,
      "r": 4.8
     },
     {
      "kind": "crow",
      "c": 5.5,
      "r": 4.5
     },
     {
      "kind": "golem",
      "c": 3.5,
      "r": 1.5
     }
    ],
    "spawn": {
     "table": [
      {
       "turn": 1,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      },
      {
       "turn": 2,
       "mons": [
        {
         "kind": "crow",
         "c": 1
        },
        {
         "kind": "fox",
         "c": 4
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 3,
       "mons": [
        {
         "kind": "golem",
         "c": 3
        },
        {
         "kind": "fox",
         "c": 5
        }
       ]
      },
      {
       "turn": 4,
       "mons": [
        {
         "kind": "crow",
         "c": 2
        },
        {
         "kind": "fox",
         "c": 4
        },
        {
         "kind": "crow",
         "c": 6
        }
       ]
      },
      {
       "turn": 5,
       "mons": [
        {
         "kind": "fox",
         "c": 1
        },
        {
         "kind": "fox",
         "c": 6
        }
       ]
      },
      {
       "turn": 6,
       "mons": [
        {
         "kind": "crow",
         "c": 3
        },
        {
         "kind": "golem",
         "c": 4
        }
       ]
      },
      {
       "turn": 7,
       "mons": [
        {
         "kind": "fox",
         "c": 2
        },
        {
         "kind": "crow",
         "c": 5
        }
       ]
      }
     ],
     "gen": {
      "rate": 0.8,
      "base": 2,
      "growEvery": 5,
      "maxRow": 4,
      "weights": [
       {
        "kind": "fox",
        "w": 3
       },
       {
        "kind": "crow",
        "w": 2
       },
       {
        "kind": "golem",
        "w": 0.4
       }
      ]
     }
    },
    "items": [
     "bell",
     "sword"
    ],
    "firstItem": "bell",
    "loadout": {
     "fixed": [
      "bell",
      "sword"
     ]
    },
    "target": {
     "nearest": [
      0.65,
      1
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "prefill": 2,
    "seed": 1070,
    "stars": {
     "by": "gate",
     "two": 4,
     "three": 5,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-08",
    "chapter": 1,
    "index": 8,
    "name": "鸦群夜袭",
    "teach": "混战·看体型换法宝",
    "hint": "鸦与蝠成群而来：葫芦清鸦、飞剑穿蝠。",
    "objective": {
     "type": "protect"
    },
    "gate": 3,
    "turnLimit": 13,
    "prefill": 6,
    "terrain": {
     "walls": {
      "L": [
       [
        3,
        5
       ],
       [
        9,
        11
       ]
      ],
      "R": [
       [
        4,
        6
       ],
       [
        9,
        11
       ]
      ]
     }
    },
    "spawn": {
     "gen": {
      "rate": 3,
      "base": 2,
      "growEvery": 4,
      "maxRow": 6,
      "weights": [
       {
        "kind": "crow",
        "w": 4
       },
       {
        "kind": "bat",
        "w": 4
       },
       {
        "kind": "fox",
        "w": 2,
        "from": 2
       }
      ]
     }
    },
    "items": [
     "sword",
     "gourd",
     "axe"
    ],
    "target": {
     "nearest": [
      0.6,
      0.97
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1080,
    "stars": {
     "by": "gate",
     "two": 2,
     "three": 3,
     "basis": "三星=全知中位（抬到下限），二星=瞄最近中位"
    }
   },
   {
    "id": "c1-09",
    "chapter": 1,
    "index": 9,
    "name": "傀阵压桥",
    "teach": "混战·重妖",
    "hint": "石傀成排、幡主护阵：先碎幡，再开洞送傀。",
    "objective": {
     "type": "protect"
    },
    "gate": 5,
    "turnLimit": 12,
    "prefill": 4,
    "terrain": {
     "walls": {
      "L": [
       [
        4,
        7
       ]
      ],
      "R": [
       [
        4,
        7
       ]
      ],
      "weak": [
       {
        "side": "L",
        "r0": 10,
        "r1": 11,
        "hp": 2
       },
       {
        "side": "R",
        "r0": 10,
        "r1": 11,
        "hp": 2
       }
      ]
     }
    },
    "spawn": {
     "gen": {
      "rate": 1.5,
      "base": 2,
      "growEvery": 4,
      "maxRow": 5,
      "weights": [
       {
        "kind": "golem",
        "w": 2
       },
       {
        "kind": "crow",
        "w": 3
       },
       {
        "kind": "banner",
        "w": 0.8,
        "from": 2
       }
      ]
     }
    },
    "items": [
     "axe",
     "cone",
     "gourd"
    ],
    "target": {
     "nearest": [
      0.55,
      0.95
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1090,
    "stars": {
     "by": "gate",
     "two": 2,
     "three": 3,
     "basis": "三星=看线中位（抬到下限），二星=瞄最近中位"
    }
   },
   {
    "id": "c1-10",
    "chapter": 1,
    "index": 10,
    "name": "断桥残道",
    "teach": "混战·地形",
    "hint": "桥面早有破洞，崖口也多——把妖往洞里、崖外送。",
    "objective": {
     "type": "fall",
     "n": 9
    },
    "gate": 8,
    "turnLimit": 10,
    "prefill": 3,
    "slip": 16,
    "terrain": {
     "walls": {
      "L": [
       [
        2,
        4
       ],
       [
        7,
        9
       ]
      ],
      "R": [
       [
        3,
        5
       ],
       [
        8,
        10
       ]
      ]
     },
     "cells": [
      {
       "c": 2,
       "r": 6,
       "t": "hole"
      },
      {
       "c": 5,
       "r": 7,
       "t": "hole"
      },
      {
       "c": 3,
       "r": 10,
       "t": "fire",
       "ttl": 0
      }
     ]
    },
    "spawn": {
     "gen": {
      "rate": 1,
      "base": 2,
      "growEvery": 5,
      "maxRow": 4,
      "weights": [
       {
        "kind": "crow",
        "w": 4
       },
       {
        "kind": "fox",
        "w": 3
       },
       {
        "kind": "golem",
        "w": 0.6,
        "from": 4
       }
      ]
     }
    },
    "items": [
     "cone",
     "gourd",
     "sword"
    ],
    "target": {
     "nearest": [
      0.4,
      0.85
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1100,
    "stars": {
     "by": "throwsLeft",
     "two": 1,
     "three": 2,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   },
   {
    "id": "c1-11",
    "chapter": 1,
    "index": 11,
    "name": "首领·石傀王",
    "teach": "首领",
    "hint": "石傀王身披重甲：重器破甲，甲尽失重，再借空洞或崖口送它下山。",
    "objective": {
     "type": "boss"
    },
    "gate": 10,
    "turnLimit": 24,
    "terrain": {
     "walls": {
      "L": [
       [
        3,
        6
       ],
       [
        10,
        12
       ]
      ],
      "R": [
       [
        4,
        7
       ],
       [
        10,
        12
       ]
      ]
     }
    },
    "initial": [
     {
      "kind": "boss",
      "c": 3.5,
      "r": 1.6
     },
     {
      "kind": "crow",
      "c": 1.9,
      "r": 3.8
     },
     {
      "kind": "crow",
      "c": 5.6,
      "r": 3.8
     },
     {
      "kind": "golem",
      "c": 1.3,
      "r": 5
     }
    ],
    "spawn": {
     "gen": {
      "rate": 0.6,
      "base": 2,
      "growEvery": 8,
      "maxRow": 3,
      "weights": [
       {
        "kind": "crow",
        "w": 4
       },
       {
        "kind": "fox",
        "w": 1
       }
      ]
     }
    },
    "summon": {
     "every": 2,
     "kind": "crow",
     "n": 2
    },
    "items": [
     "axe",
     "seal",
     "gourd"
    ],
    "target": {
     "nearest": [
      0.3,
      0.75
     ],
     "oracle": [
      0.9,
      1
     ]
    },
    "seed": 1110,
    "stars": {
     "by": "throwsLeft",
     "two": 2,
     "three": 8,
     "basis": "三星=看线中位，二星=瞄最近中位"
    }
   }
  ]
 }
];
