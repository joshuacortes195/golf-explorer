// numbers every part of the shot uses, all in metres, kilograms, seconds and radians

// ball size and weight from the rules of golf: at most 45.93 g and at least 42.67 mm across
export const BALL_MASS = 0.04593;
export const BALL_RADIUS = 0.021335;
export const BALL_AREA = Math.PI * BALL_RADIUS * BALL_RADIUS;
export const GRAVITY = 9.81;

// dry air at sea level and 21 C
export const AIR_DENSITY = 1.2;
export const AIR_VISCOSITY = 1.82e-5;

// the hole is 4.25 inches across in the rules of golf
export const HOLE_RADIUS = 0.054;

// unit changes, golf numbers come in yards and miles an hour
export const YARD = 0.9144;
export const MPH = 0.44704;
export const RPM = (2 * Math.PI) / 60;
export const DEG = Math.PI / 180;
