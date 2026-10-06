// Numbers shared by the physics, the robot brain and the renderer.
// Sources: microduck_rl/scripts/infer_policy.py, the v5 policy manifest
// (pollen-robotics/microduck-policies) and duck-ipc-proto in microduck.

// Joint order of the 14 actuators, as in the MJCF and the ONNX metadata.
export const JOINT_NAMES = [
  "left_hip_yaw", "left_hip_roll", "left_hip_pitch", "left_knee", "left_ankle",
  "neck_pitch", "head_pitch", "head_yaw", "head_roll",
  "right_hip_yaw", "right_hip_roll", "right_hip_pitch", "right_knee", "right_ankle",
];

// The home pose. Actions are offsets from it, joint observations are relative to it.
export const DEFAULT_POSE = new Float32Array([
  0, -0.08726646259971647, -0.457924, -0.004940, 0.452984,
  0.3490658503988659, 0.3490658503988659, 0, 0,
  0, 0.08726646259971647, 0.457924, 0.004940, -0.452984,
]);

export const NUM_JOINTS = 14;
export const OBS_SIZE = 61; // gyro 3, gravity 3, joint pos 14, joint vel 14, last action 14, command 13
export const CMD_SIZE = 13; // twist 3, head 4, body pose 6
export const TIMESTEP = 0.005; // physics step, s
export const DECIMATION = 4; // physics steps per policy step
export const CTRL_DT = TIMESTEP * DECIMATION; // 0.02 s: the policies run at 50 Hz
export const HOME_Z = 0.125; // trunk height the duck is placed at

// Same rule as robotd: a continuous intent (move, head, mouth) that is not
// repeated stops having an effect after this long.
export const INTENT_TTL = 0.5;

// Velocity ranges the walking policy was trained on (microduck_velocity_env_cfg.py).
export const VX_MAX = 0.4;
export const VY_MAX = 0.3;
export const VYAW_MAX = 1.5; // the gamepad's full deflection; trained range is ±1.0

// Head command caps the policy was trained with: neck/head pitch ±1.1, yaw ±1.4, roll ±0.31.
export const HEAD_MAX = [1.1, 1.1, 1.4, 0.31];

// Skills, from manifest.json (v5). duration in seconds of policy control.
export const SKILLS = {
  kick_left: { policy: "ball_kick_left", duration: 0.5, settle: 0.6 },
  kick_right: { policy: "ball_kick_right", duration: 0.5, settle: 0.6 },
  roulade: { policy: "roulade", duration: 1.0, settle: 2.5 },
  ground_pick: { policy: "alpha_ground_pick", duration: 2.8, settle: 0.4, phasePeriod: 4.0 },
  sit_toggle: { policy: "alpha_sitstand", sitSeconds: 2.0, riseSeconds: 2.0 },
};

export const POLICY_FILES = {
  walk: "velstand", // walks, stands still at zero command, and gets up after a fall
  ball_kick_left: "ball_kick_left",
  ball_kick_right: "ball_kick_right",
  roulade: "roulade",
  alpha_ground_pick: "alpha_ground_pick",
  alpha_sitstand: "alpha_sitstand",
};

// The play area: a square arena, the duck starts in the middle facing +X.
export const ARENA_HALF = 1.5; // m
export const BALL_RADIUS = 0.035; // the 70 mm ball the kick policies were trained with
export const BALL_PARK = [40, 0, BALL_RADIUS]; // where the ball waits when not in play
