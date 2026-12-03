// Which real HA entities populate each mockup room. Explicit and curated,
// not auto-discovered from the Area registry — the live instance has a lot
// of duplicate/orphaned entities and non-room devices (network switch LEDs,
// sensor status lights) mixed into area assignments, so blind auto-mapping
// produced garbage. Edit this file to add more rooms/entities as the app
// grows; each entry just needs a valid light entity_id from your instance.
//
// MVP scope (2026-08-05): lighting only. Climate is not included anywhere
// in this file on purpose — no climate entities exist in this HA instance
// (verified via live search, not assumed) except the Hallway thermostat,
// wired separately in index.html's Ambient Comfort tile.
//
// Expanded 2026-08-06 with 3 more rooms (Office, Master Bedroom, Dining
// Room) so the Ambient screen's room row can cover the whole house, not
// just the original 3. Each entity below was confirmed live via
// get_state before adding — same duplicate-entity caution as the
// original 3 (many devices in this house have a dead/unavailable twin).

const ROOM_ENTITY_MAP = {
  // media_player is the Harman Kardon Aura over AirPlay via Music Assistant
  // (added 2026-11-07; it plays the arrival jazz). The Home Assistant Voice
  // PE here was confirmed defective, so it is not used. TV is the real
  // Apple TV (media_player.living_room_2, area_id: living_room).
  living: {
    lighting: [
      "light.living_room_couch",
      "light.spot",
      "light.floor",
    ],
    media_player: "media_player.hk_aura_wf",
    tv: "media_player.living_room_2",
    airQuality: { pm25: "sensor.h5106_3136_pm25", temp: "sensor.h5106_3136_temperature", humidity: "sensor.h5106_3136_humidity" },
  },
  // media_player added 2026-08-06 — pilot room for wiring real per-room
  // speakers/TVs. Kitchen's Sonos speaker is oddly entity-id'd
  // "media_player.utility_room" (friendly_name "Kitchen") — a real house
  // naming quirk, not a mistake; confirmed live (area_id: kitchen,
  // volume_level 0.77, idle). TV picked from several near-duplicate
  // "Kitchen TV 2" entities — this one has no numeric HA-generated
  // suffix, the others (_2, _airplay) are Cast/AirPlay bridge duplicates
  // of the same physical set.
  kitchen: {
    lighting: [
      "light.kitchen_lifx_ceiling",
      // "COB Kitchen Sink" exists only in Homey now (id 1b271f7c-a102-477a-acd3-9608485a531a);
      // its HA light entity is gone. Re-add here only if it comes back into HA.
    ],
    media_player: "media_player.utility_room",
    tv: "media_player.kitchen_tv_2",
    // No airQuality here — the Smart Air Purifier only reports the
    // computed AQI number (confirmed broken, see index.html's renderHero),
    // no raw PM2.5/temp/humidity sensors like the other rooms' Govee AQ
    // monitors have. Nothing real to show for this room.
  },
  // No speaker/TV added here — the only media_player candidates in Utility
  // Room's area are appliance-adjacent, not a real listening device.
  utility: {
    lighting: [
      "light.h61b3_785f",
      "light.entry_smells_diffuser_nightlight",
    ],
    tv: "media_player.utility_room_tv_2",
    airQuality: { pm25: "sensor.utility_room_air_quality_pm25", temp: "sensor.utility_room_air_quality_temperature", humidity: "sensor.utility_room_air_quality_humidity" },
  },
  // Speaker is "Veda" (a real house nickname for this room's Google Home,
  // not a mistake) — not area-tagged in HA's registry the way Kitchen's
  // was, confirmed instead by cross-referencing the device list (device
  // "Google Home Veda" -> area_id office) plus get_state (live, Music
  // Assistant Queue). No TV device exists in this room.
  office: {
    lighting: [
      "light.floor_lamp_office",
    ],
    media_player: "media_player.veda",
    airQuality: { pm25: "sensor.h5106_1378_pm25", temp: "sensor.h5106_1378_temperature", humidity: "sensor.h5106_1378_humidity" },
  },
  // Speaker is the Google Home Mini (master_bedroom_speaker), not the
  // HT-A3000 soundbar (that's TV-paired audio, not an independent music
  // zone) and not "Master Bathroom" (a different physical room's Sonos).
  master: {
    lighting: [
      "light.h612d_1746",
      "light.galaxy_bk_5", // Closet Light (Tuya, added 2026-11-30)
    ],
    media_player: "media_player.master_bedroom_speaker",
    tv: "media_player.master_bedroom_tv_2",
    airQuality: { pm25: "sensor.h5106_568d_pm25", temp: "sensor.h5106_568d_temperature", humidity: "sensor.h5106_568d_humidity" },
  },
  // TV picked as the Cast-bridge entity (dining_room_tcl_tv, matches the
  // same supported_features scheme as Kitchen/Utility's working Cast
  // entities) over the native-integration duplicate (55a300w_television)
  // for consistency with the pattern already verified live in Kitchen.
  // No airQuality here — this room's Qingping sensor never comes through HA
  // (qingping_cgs1 integration won't load). Real data is pulled straight from
  // Qingping's Cloud API via a Homey flow and polled directly in index.html
  // (DINING_ROOM_AQ_DEVICE_ID / pollDiningRoomAQ), not through this map.
  // Hallway (added 2026-11-12): Hallway 1 and 2 (color_temp + hs, confirmed live)
  // and the Nest thermostat, which Homey drives (same device as the Ambient
  // Comfort tile), so tapping that tile lands on real controls.
  // Foyer (added 2026-11-13): the Front Foyer light by the wall tablet
  // (Tuya, HA area "foyer"). Replaces Master on the ambient screen.
  foyer: {
    lighting: ["light.galaxy_bk_3"],
  },
  hallway: {
    lighting: ["light.galaxy_bk", "light.galaxy_bk_2"],
    climateDeviceId: "7d030c67-4001-483b-8765-75f7d34efa59",
  },
  dining: {
    lighting: [
      "light.dining_room_right_2",
      "light.dining_room_dining_room_oval", // LIFX oval (2026-11-30)
      "light.dining_room_fan_light", // Dreo fan light (2026-12-01)
    ],
    media_player: "media_player.dining_room_speaker",
    tv: "media_player.dining_room_tcl_tv",
  },
  // Bedroom 4 (guest bedroom) — fan-integrated light physically removed
  // (2026-08-06, Mike's call). No real light for this room right now;
  // real switches + fixtures (and eventually the fan itself) are coming
  // later. Add the new light entity_id here once installed.
  bedroom4: {
    lighting: [],
    media_player: "media_player.bedroom_4_speaker",
    tv: "media_player.guest_bedroom_tv_2",
    airQuality: { pm25: "sensor.h5106_2a62_pm25", temp: "sensor.h5106_2a62_temperature", humidity: "sensor.h5106_2a62_humidity" },
  },
  // Bedroom 3 — area_id "bedroom" in HA's Area registry is actually named
  // "Bedroom 3" (confusingly, not "bedroom_3"). First search missed this;
  // real light is "Rocco Ceiling" (fan-integrated pair, same deferred
  // cleanup as other ceiling-fan light pairs this session — just using
  // one of the two here). No TV device exists in this room.
  bedroom3: {
    // Rocco Ceiling's HA light entities were MQTT/Homie ghosts and are deleted
    // (neither HA nor Homey has a real light for this room, verified 2026-10-14).
    // 2026-12-02: the LIFX guest bath east ceiling is the nearest real light.
    lighting: ["light.guest_bathroom_east_guest_bathroom_east_ceiling", "light.wiz_rgbw_tunable_88d2c4"], // + guest shower WiZ (added to HA 2026-12-02)
    media_player: "media_player.bedroom_3_speaker",
    airQuality: { pm25: "sensor.bedroom_3_air_quality_pm25", temp: "sensor.bedroom_3_air_quality_temperature", humidity: "sensor.bedroom_3_air_quality_humidity" },
  },
  // Master Bathroom (added 2026-09-25) — previously had no lighting entry
  // at all here, so masterbath's lighting array stayed permanently empty
  // (see index.html's ROOMS.masterbath comment, which only mentioned the
  // 4 real moods). One real light in this area (confirmed live via
  // search_entities/get_state, area_id: master_bathroom): a WiZ RGBW
  // tunable bulb, supported_color_modes ["color_temp","rgbw"], currently
  // off. media_player added 2026-11-07: the Music Assistant entity for the
  // Master Bathroom Sonos, which is what script.weekday_shower_flow moves the
  // queue to. No TV/airQuality candidates in this area.
  masterbath: {
    lighting: [
      "light.wiz_rgbw_tunable_89a260",
    ],
    media_player: "media_player.master_bathroom_ma",
  },
};
