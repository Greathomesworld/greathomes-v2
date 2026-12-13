import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
  getEquivalentAmenitySlugs,
  normalizeAmenityCategory,
  type CanonicalAmenityCategory,
} from './amenityTaxonomy';

export interface MasterAmenityCatalogueItem {
  id: string;
  slug: string;
  name: string;
  category: CanonicalAmenityCategory;
  icon: string;
}

/**
 * Authoritative Great Homes V2 Residential Amenity Master Catalogue (203 Active Amenities)
 *
 * Combines the 4 core preview master records (`fitness-center`, `swimming-pool`, `clubhouse`,
 * `landscaped-gardens`) with the 199 non-duplicate records from
 * `data/amenities/Great_Homes_200_Amenities_Cleaned.csv` across all 9 canonical categories:
 * OUTDOOR (42), FITNESS (31), GENERAL (24), WELLNESS (21), SECURITY (21),
 * COMMUNITY (20), CLUBHOUSE (17), ECO (14), INDOOR (13).
 *
 * Client- and server-safe (zero fs / React dependencies).
 */
export const AUTHORITATIVE_MASTER_AMENITIES: readonly MasterAmenityCatalogueItem[] = [
  // Core 4 Initial Preview Master Amenities
  { id: 'fitness-center', slug: 'fitness-center', name: 'State-of-the-Art Fitness Center', category: 'FITNESS', icon: 'dumbbell' },
  { id: 'swimming-pool', slug: 'swimming-pool', name: 'Swimming Pool', category: 'WELLNESS', icon: 'waves' },
  { id: 'clubhouse', slug: 'clubhouse', name: 'Luxury Clubhouse', category: 'COMMUNITY', icon: 'building' },
  { id: 'landscaped-gardens', slug: 'landscaped-gardens', name: 'Landscaped Reflexology Gardens', category: 'OUTDOOR', icon: 'trees' },

  // Complete Great Homes 200 Master Catalogue (Rows 2..200; Row 1 is swimming-pool above)
  { id: 'rooftop-pool', slug: 'rooftop-pool', name: 'Rooftop Pool', category: 'WELLNESS', icon: 'waves' },
  { id: 'kids-splash-pool', slug: 'kids-splash-pool', name: "Kids' Splash Pool", category: 'WELLNESS', icon: 'waves' },
  { id: 'infinity-pool', slug: 'infinity-pool', name: 'Infinity Pool', category: 'WELLNESS', icon: 'waves' },
  { id: 'temperature-controlled-pool', slug: 'temperature-controlled-pool', name: 'Temperature-Controlled Pool', category: 'WELLNESS', icon: 'thermometer' },
  { id: 'jacuzzi', slug: 'jacuzzi', name: 'Jacuzzi', category: 'WELLNESS', icon: 'bath' },
  { id: 'steam-and-sauna', slug: 'steam-and-sauna', name: 'Steam & Sauna', category: 'WELLNESS', icon: 'thermometer' },
  { id: 'equipped-gym', slug: 'equipped-gym', name: 'Equipped Gym', category: 'FITNESS', icon: 'dumbbell' },
  { id: 'outdoor-gym', slug: 'outdoor-gym', name: 'Outdoor Gym', category: 'FITNESS', icon: 'dumbbell' },
  { id: 'crossfit-zone', slug: 'crossfit-zone', name: 'CrossFit Zone', category: 'FITNESS', icon: 'dumbbell' },
  { id: 'yoga-studio', slug: 'yoga-studio', name: 'Yoga Studio', category: 'WELLNESS', icon: 'activity' },
  { id: 'meditation-pavilion', slug: 'meditation-pavilion', name: 'Meditation Pavilion', category: 'WELLNESS', icon: 'flower-2' },
  { id: 'jogging-track', slug: 'jogging-track', name: 'Jogging Track', category: 'FITNESS', icon: 'footprints' },
  { id: 'acupressure-walk', slug: 'acupressure-walk', name: 'Acupressure Walk', category: 'WELLNESS', icon: 'footprints' },
  { id: 'aerobics-and-zumba-studio', slug: 'aerobics-and-zumba-studio', name: 'Aerobics & Zumba Studio', category: 'FITNESS', icon: 'activity' },
  { id: 'spa-and-wellness-center', slug: 'spa-and-wellness-center', name: 'Spa & Wellness Center', category: 'WELLNESS', icon: 'sparkles' },
  { id: 'salon-and-health-club', slug: 'salon-and-health-club', name: 'Salon & Health Club', category: 'WELLNESS', icon: 'sparkles' },
  { id: 'physiotherapy-room', slug: 'physiotherapy-room', name: 'Physiotherapy Room', category: 'WELLNESS', icon: 'heart-pulse' },
  { id: 'massage-room', slug: 'massage-room', name: 'Massage Room', category: 'WELLNESS', icon: 'sparkles' },
  { id: 'open-air-yoga-lawn', slug: 'open-air-yoga-lawn', name: 'Open-Air Yoga Lawn', category: 'WELLNESS', icon: 'flower-2' },
  { id: 'hydrotherapy-pool', slug: 'hydrotherapy-pool', name: 'Hydrotherapy Pool', category: 'WELLNESS', icon: 'bath' },
  { id: 'calisthenics-park', slug: 'calisthenics-park', name: 'Calisthenics Park', category: 'FITNESS', icon: 'dumbbell' },
  { id: 'pilates-studio', slug: 'pilates-studio', name: 'Pilates Studio', category: 'FITNESS', icon: 'activity' },
  { id: 'wellness-consultation-room', slug: 'wellness-consultation-room', name: 'Wellness Consultation Room', category: 'WELLNESS', icon: 'heart-pulse' },
  { id: 'oxygen-and-relaxation-lounge', slug: 'oxygen-and-relaxation-lounge', name: 'Oxygen & Relaxation Lounge', category: 'WELLNESS', icon: 'wind' },
  { id: 'badminton-court', slug: 'badminton-court', name: 'Badminton Court', category: 'FITNESS', icon: 'trophy' },
  { id: 'lawn-tennis-court', slug: 'lawn-tennis-court', name: 'Lawn Tennis Court', category: 'FITNESS', icon: 'trophy' },
  { id: 'basketball-court', slug: 'basketball-court', name: 'Basketball Court', category: 'FITNESS', icon: 'volleyball' },
  { id: 'squash-court', slug: 'squash-court', name: 'Squash Court', category: 'FITNESS', icon: 'trophy' },
  { id: 'volleyball-court', slug: 'volleyball-court', name: 'Volleyball Court', category: 'FITNESS', icon: 'volleyball' },
  { id: 'multipurpose-court', slug: 'multipurpose-court', name: 'Multipurpose Court', category: 'FITNESS', icon: 'volleyball' },
  { id: 'futsal-arena', slug: 'futsal-arena', name: 'Futsal Arena', category: 'FITNESS', icon: 'volleyball' },
  { id: 'box-cricket-pitch', slug: 'box-cricket-pitch', name: 'Box Cricket Pitch', category: 'FITNESS', icon: 'volleyball' },
  { id: 'table-tennis-room', slug: 'table-tennis-room', name: 'Table Tennis Room', category: 'INDOOR', icon: 'circle-dot' },
  { id: 'billiards-and-pool-room', slug: 'billiards-and-pool-room', name: 'Billiards & Pool Room', category: 'INDOOR', icon: 'circle-dot' },
  { id: 'carrom-and-chess-lounge', slug: 'carrom-and-chess-lounge', name: 'Carrom & Chess Lounge', category: 'INDOOR', icon: 'dices' },
  { id: 'indoor-games-room', slug: 'indoor-games-room', name: 'Indoor Games Room', category: 'INDOOR', icon: 'gamepad-2' },
  { id: 'skating-rink', slug: 'skating-rink', name: 'Skating Rink', category: 'FITNESS', icon: 'activity' },
  { id: 'cycling-track', slug: 'cycling-track', name: 'Cycling Track', category: 'FITNESS', icon: 'bike' },
  { id: 'golf-putting-green', slug: 'golf-putting-green', name: 'Golf Putting Green', category: 'FITNESS', icon: 'flag' },
  { id: 'virtual-golf-simulator', slug: 'virtual-golf-simulator', name: 'Virtual Golf Simulator', category: 'INDOOR', icon: 'target' },
  { id: 'archery-zone', slug: 'archery-zone', name: 'Archery Zone', category: 'FITNESS', icon: 'target' },
  { id: 'rock-climbing-wall', slug: 'rock-climbing-wall', name: 'Rock Climbing Wall', category: 'FITNESS', icon: 'mountain' },
  { id: 'adventure-rope-course', slug: 'adventure-rope-course', name: 'Adventure Rope Course', category: 'FITNESS', icon: 'mountain' },
  { id: 'bowling-alley', slug: 'bowling-alley', name: 'Bowling Alley', category: 'INDOOR', icon: 'circle-dot' },
  { id: 'arcade-and-dart-zone', slug: 'arcade-and-dart-zone', name: 'Arcade & Dart Zone', category: 'INDOOR', icon: 'gamepad-2' },
  { id: 'pickleball-court', slug: 'pickleball-court', name: 'Pickleball Court', category: 'FITNESS', icon: 'trophy' },
  { id: 'padel-tennis-court', slug: 'padel-tennis-court', name: 'Padel Tennis Court', category: 'FITNESS', icon: 'trophy' },
  { id: 'kabaddi-and-kho-kho-court', slug: 'kabaddi-and-kho-kho-court', name: 'Kabaddi & Kho-Kho Court', category: 'FITNESS', icon: 'medal' },
  { id: 'golf-driving-range', slug: 'golf-driving-range', name: 'Golf Driving Range', category: 'FITNESS', icon: 'flag' },
  { id: 'jogging-and-cycling-loop', slug: 'jogging-and-cycling-loop', name: 'Jogging & Cycling Loop', category: 'FITNESS', icon: 'footprints' },
  { id: 'half-basketball-court', slug: 'half-basketball-court', name: 'Half Basketball Court', category: 'FITNESS', icon: 'volleyball' },
  { id: 'badminton-lawn', slug: 'badminton-lawn', name: 'Badminton Lawn', category: 'FITNESS', icon: 'trophy' },
  { id: 'boxing-ring', slug: 'boxing-ring', name: 'Boxing Ring', category: 'FITNESS', icon: 'medal' },
  { id: 'martial-arts-studio', slug: 'martial-arts-studio', name: 'Martial Arts Studio', category: 'FITNESS', icon: 'medal' },
  { id: 'grand-clubhouse', slug: 'grand-clubhouse', name: 'Grand Clubhouse', category: 'CLUBHOUSE', icon: 'building-2' },
  { id: 'banquet-hall', slug: 'banquet-hall', name: 'Banquet Hall', category: 'CLUBHOUSE', icon: 'building-2' },
  { id: 'party-lawn', slug: 'party-lawn', name: 'Party Lawn', category: 'OUTDOOR', icon: 'party-popper' },
  { id: 'mini-theatre', slug: 'mini-theatre', name: 'Mini-Theatre', category: 'INDOOR', icon: 'film' },
  { id: 'open-air-amphitheatre', slug: 'open-air-amphitheatre', name: 'Open-Air Amphitheatre', category: 'CLUBHOUSE', icon: 'mic' },
  { id: 'barbeque-deck', slug: 'barbeque-deck', name: 'Barbeque Deck', category: 'OUTDOOR', icon: 'flame' },
  { id: 'sky-lounge', slug: 'sky-lounge', name: 'Sky Lounge', category: 'CLUBHOUSE', icon: 'armchair' },
  { id: 'skywalk', slug: 'skywalk', name: 'Skywalk', category: 'OUTDOOR', icon: 'compass' },
  { id: 'coffee-lounge', slug: 'coffee-lounge', name: 'Coffee Lounge', category: 'CLUBHOUSE', icon: 'coffee' },
  { id: 'library-and-reading-room', slug: 'library-and-reading-room', name: 'Library & Reading Room', category: 'INDOOR', icon: 'book-open' },
  { id: 'cards-room', slug: 'cards-room', name: 'Cards Room', category: 'INDOOR', icon: 'dices' },
  { id: 'karaoke-and-music-room', slug: 'karaoke-and-music-room', name: 'Karaoke & Music Room', category: 'INDOOR', icon: 'music' },
  { id: 'art-and-craft-studio', slug: 'art-and-craft-studio', name: 'Art & Craft Studio', category: 'INDOOR', icon: 'palette' },
  { id: 'festival-podium', slug: 'festival-podium', name: 'Festival Podium', category: 'CLUBHOUSE', icon: 'party-popper' },
  { id: 'adda-zone', slug: 'adda-zone', name: 'Adda Zone', category: 'COMMUNITY', icon: 'users' },
  { id: 'waterfront-deck', slug: 'waterfront-deck', name: 'Waterfront Deck', category: 'OUTDOOR', icon: 'waves' },
  { id: 'stargazing-deck', slug: 'stargazing-deck', name: 'Stargazing Deck', category: 'OUTDOOR', icon: 'telescope' },
  { id: 'bonfire-pit', slug: 'bonfire-pit', name: 'Bonfire Pit', category: 'OUTDOOR', icon: 'flame' },
  { id: 'resident-lounge', slug: 'resident-lounge', name: 'Resident Lounge', category: 'CLUBHOUSE', icon: 'armchair' },
  { id: 'guest-suites', slug: 'guest-suites', name: 'Guest Suites', category: 'CLUBHOUSE', icon: 'bed-double' },
  { id: 'cigar-and-wine-lounge', slug: 'cigar-and-wine-lounge', name: 'Cigar & Wine Lounge', category: 'CLUBHOUSE', icon: 'wine' },
  { id: 'private-dining-room', slug: 'private-dining-room', name: 'Private Dining Room', category: 'CLUBHOUSE', icon: 'utensils' },
  { id: 'podcast-and-media-studio', slug: 'podcast-and-media-studio', name: 'Podcast & Media Studio', category: 'CLUBHOUSE', icon: 'mic' },
  { id: 'culinary-and-baking-studio', slug: 'culinary-and-baking-studio', name: 'Culinary & Baking Studio', category: 'CLUBHOUSE', icon: 'chef-hat' },
  { id: 'rooftop-observatory', slug: 'rooftop-observatory', name: 'Rooftop Observatory', category: 'OUTDOOR', icon: 'telescope' },
  { id: 'exhibition-gallery', slug: 'exhibition-gallery', name: 'Exhibition Gallery', category: 'CLUBHOUSE', icon: 'palette' },
  { id: 'puja-and-cultural-plaza', slug: 'puja-and-cultural-plaza', name: 'Puja & Cultural Plaza', category: 'COMMUNITY', icon: 'party-popper' },
  { id: 'open-air-cinema', slug: 'open-air-cinema', name: 'Open-Air Cinema', category: 'OUTDOOR', icon: 'film' },
  { id: 'poolside-cabanas', slug: 'poolside-cabanas', name: 'Poolside Cabanas', category: 'WELLNESS', icon: 'umbrella' },
  { id: 'sunken-seating-lounge', slug: 'sunken-seating-lounge', name: 'Sunken Seating Lounge', category: 'CLUBHOUSE', icon: 'armchair' },
  { id: 'terrace-party-deck', slug: 'terrace-party-deck', name: 'Terrace Party Deck', category: 'CLUBHOUSE', icon: 'party-popper' },
  { id: 'gaming-and-e-sports-lounge', slug: 'gaming-and-e-sports-lounge', name: 'Gaming & E-Sports Lounge', category: 'INDOOR', icon: 'gamepad-2' },
  { id: 'community-radio-and-av-room', slug: 'community-radio-and-av-room', name: 'Community Radio & AV Room', category: 'CLUBHOUSE', icon: 'radio' },
  { id: 'heritage-courtyard', slug: 'heritage-courtyard', name: 'Heritage Courtyard', category: 'OUTDOOR', icon: 'tent' },
  { id: 'gazebo-sit-outs', slug: 'gazebo-sit-outs', name: 'Gazebo Sit-Outs', category: 'OUTDOOR', icon: 'tent' },
  { id: 'childrens-play-area', slug: 'childrens-play-area', name: "Children's Play Area", category: 'COMMUNITY', icon: 'baby' },
  { id: 'toddler-creche', slug: 'toddler-creche', name: 'Toddler Creche', category: 'COMMUNITY', icon: 'baby' },
  { id: 'sandpit-and-swings', slug: 'sandpit-and-swings', name: 'Sandpit & Swings', category: 'OUTDOOR', icon: 'baby' },
  { id: 'kids-treehouse', slug: 'kids-treehouse', name: "Kids' Treehouse", category: 'OUTDOOR', icon: 'trees' },
  { id: 'senior-citizen-sit-out', slug: 'senior-citizen-sit-out', name: 'Senior Citizen Sit-Out', category: 'COMMUNITY', icon: 'armchair' },
  { id: 'senior-citizen-garden', slug: 'senior-citizen-garden', name: 'Senior Citizen Garden', category: 'OUTDOOR', icon: 'trees' },
  { id: 'pet-park', slug: 'pet-park', name: 'Pet Park', category: 'COMMUNITY', icon: 'paw-print' },
  { id: 'family-picnic-lawn', slug: 'family-picnic-lawn', name: 'Family Picnic Lawn', category: 'OUTDOOR', icon: 'tent' },
  { id: 'daycare-and-nursing-room', slug: 'daycare-and-nursing-room', name: 'Daycare & Nursing Room', category: 'COMMUNITY', icon: 'heart-handshake' },
  { id: 'kids-study-room', slug: 'kids-study-room', name: "Kids' Study Room", category: 'COMMUNITY', icon: 'book-open' },
  { id: 'outdoor-board-games', slug: 'outdoor-board-games', name: 'Outdoor Board Games', category: 'OUTDOOR', icon: 'dices' },
  { id: 'stroller-friendly-ramps', slug: 'stroller-friendly-ramps', name: 'Stroller-Friendly Ramps', category: 'COMMUNITY', icon: 'accessibility' },
  { id: 'community-kitchen', slug: 'community-kitchen', name: 'Community Kitchen', category: 'COMMUNITY', icon: 'utensils' },
  { id: 'kids-trampoline-zone', slug: 'kids-trampoline-zone', name: "Kids' Trampoline Zone", category: 'COMMUNITY', icon: 'activity' },
  { id: 'sensory-play-garden', slug: 'sensory-play-garden', name: 'Sensory Play Garden', category: 'OUTDOOR', icon: 'sprout' },
  { id: 'kids-cycling-track', slug: 'kids-cycling-track', name: "Kids' Cycling Track", category: 'OUTDOOR', icon: 'bike' },
  { id: 'elderly-wellness-corner', slug: 'elderly-wellness-corner', name: 'Elderly Wellness Corner', category: 'WELLNESS', icon: 'heart-handshake' },
  { id: 'pet-grooming-station', slug: 'pet-grooming-station', name: 'Pet Grooming Station', category: 'COMMUNITY', icon: 'paw-print' },
  { id: 'pet-agility-zone', slug: 'pet-agility-zone', name: 'Pet Agility Zone', category: 'COMMUNITY', icon: 'paw-print' },
  { id: 'family-hammock-garden', slug: 'family-hammock-garden', name: 'Family Hammock Garden', category: 'OUTDOOR', icon: 'leaf' },
  { id: 'kids-splash-pad', slug: 'kids-splash-pad', name: "Kids' Splash Pad", category: 'WELLNESS', icon: 'waves' },
  { id: 'toy-library', slug: 'toy-library', name: 'Toy Library', category: 'COMMUNITY', icon: 'book-open' },
  { id: 'kids-art-wall', slug: 'kids-art-wall', name: "Kids' Art Wall", category: 'COMMUNITY', icon: 'palette' },
  { id: 'senior-chess-and-adda-corner', slug: 'senior-chess-and-adda-corner', name: 'Senior Chess & Adda Corner', category: 'COMMUNITY', icon: 'dices' },
  { id: 'nursing-and-baby-care-room', slug: 'nursing-and-baby-care-room', name: 'Nursing & Baby Care Room', category: 'COMMUNITY', icon: 'baby' },
  { id: 'landscaped-gardens-enclave', slug: 'landscaped-gardens-enclave', name: 'Landscaped Gardens', category: 'OUTDOOR', icon: 'trees' },
  { id: 'podium-garden', slug: 'podium-garden', name: 'Podium Garden', category: 'OUTDOOR', icon: 'leaf' },
  { id: 'dense-tree-canopy', slug: 'dense-tree-canopy', name: 'Dense Tree Canopy', category: 'OUTDOOR', icon: 'trees' },
  { id: 'natural-water-body', slug: 'natural-water-body', name: 'Natural Water Body', category: 'OUTDOOR', icon: 'waves' },
  { id: 'lakefront-promenade', slug: 'lakefront-promenade', name: 'Lakefront Promenade', category: 'OUTDOOR', icon: 'waves' },
  { id: 'waterfall-and-fountains', slug: 'waterfall-and-fountains', name: 'Waterfall & Fountains', category: 'OUTDOOR', icon: 'waves' },
  { id: 'herbal-garden', slug: 'herbal-garden', name: 'Herbal Garden', category: 'OUTDOOR', icon: 'sprout' },
  { id: 'butterfly-garden', slug: 'butterfly-garden', name: 'Butterfly Garden', category: 'OUTDOOR', icon: 'bird' },
  { id: 'organic-kitchen-garden', slug: 'organic-kitchen-garden', name: 'Organic Kitchen Garden', category: 'OUTDOOR', icon: 'sprout' },
  { id: 'zen-rock-garden', slug: 'zen-rock-garden', name: 'Zen Rock Garden', category: 'OUTDOOR', icon: 'leaf' },
  { id: 'pergola-walkways', slug: 'pergola-walkways', name: 'Pergola Walkways', category: 'OUTDOOR', icon: 'tent' },
  { id: 'viewing-deck', slug: 'viewing-deck', name: 'Viewing Deck', category: 'OUTDOOR', icon: 'compass' },
  { id: 'lotus-and-lily-pond', slug: 'lotus-and-lily-pond', name: 'Lotus & Lily Pond', category: 'OUTDOOR', icon: 'flower-2' },
  { id: 'aroma-garden', slug: 'aroma-garden', name: 'Aroma Garden', category: 'OUTDOOR', icon: 'flower-2' },
  { id: 'bamboo-grove', slug: 'bamboo-grove', name: 'Bamboo Grove', category: 'OUTDOOR', icon: 'trees' },
  { id: 'miyawaki-forest', slug: 'miyawaki-forest', name: 'Miyawaki Forest', category: 'ECO', icon: 'trees' },
  { id: 'sculpture-garden', slug: 'sculpture-garden', name: 'Sculpture Garden', category: 'OUTDOOR', icon: 'palette' },
  { id: 'stepping-stone-pathways', slug: 'stepping-stone-pathways', name: 'Stepping Stone Pathways', category: 'OUTDOOR', icon: 'footprints' },
  { id: 'central-green-lawn', slug: 'central-green-lawn', name: 'Central Green Lawn', category: 'OUTDOOR', icon: 'leaf' },
  { id: 'vertical-green-walls', slug: 'vertical-green-walls', name: 'Vertical Green Walls', category: 'OUTDOOR', icon: 'sprout' },
  { id: 'fruit-orchard', slug: 'fruit-orchard', name: 'Fruit Orchard', category: 'OUTDOOR', icon: 'trees' },
  { id: 'sensory-herb-trail', slug: 'sensory-herb-trail', name: 'Sensory Herb Trail', category: 'OUTDOOR', icon: 'sprout' },
  { id: 'bird-watching-deck', slug: 'bird-watching-deck', name: 'Bird-Watching Deck', category: 'OUTDOOR', icon: 'bird' },
  { id: 'rain-garden', slug: 'rain-garden', name: 'Rain Garden', category: 'ECO', icon: 'droplets' },
  { id: 'terrace-garden', slug: 'terrace-garden', name: 'Terrace Garden', category: 'OUTDOOR', icon: 'leaf' },
  { id: '24-7-gated-security', slug: '24-7-gated-security', name: '24/7 Gated Security', category: 'SECURITY', icon: 'shield-check' },
  { id: 'multi-tier-security', slug: 'multi-tier-security', name: 'Multi-Tier Security', category: 'SECURITY', icon: 'shield-check' },
  { id: 'cctv-surveillance', slug: 'cctv-surveillance', name: 'CCTV Surveillance', category: 'SECURITY', icon: 'cctv' },
  { id: 'video-door-phone', slug: 'video-door-phone', name: 'Video Door Phone', category: 'SECURITY', icon: 'phone' },
  { id: 'intercom-facility', slug: 'intercom-facility', name: 'Intercom Facility', category: 'SECURITY', icon: 'phone' },
  { id: 'biometric-access', slug: 'biometric-access', name: 'Biometric Access', category: 'SECURITY', icon: 'fingerprint' },
  { id: 'firefighting-system', slug: 'firefighting-system', name: 'Firefighting System', category: 'SECURITY', icon: 'flame' },
  { id: 'seismic-sensors', slug: 'seismic-sensors', name: 'Seismic Sensors', category: 'SECURITY', icon: 'siren' },
  { id: 'smart-home-automation', slug: 'smart-home-automation', name: 'Smart Home Automation', category: 'GENERAL', icon: 'wifi' },
  { id: 'common-area-wi-fi', slug: 'common-area-wi-fi', name: 'Common Area Wi-Fi', category: 'GENERAL', icon: 'wifi' },
  { id: 'anpr-vehicle-entry', slug: 'anpr-vehicle-entry', name: 'ANPR Vehicle Entry', category: 'SECURITY', icon: 'cctv' },
  { id: 'boom-barriers', slug: 'boom-barriers', name: 'Boom Barriers', category: 'SECURITY', icon: 'shield-check' },
  { id: 'panic-alarm-buttons', slug: 'panic-alarm-buttons', name: 'Panic Alarm Buttons', category: 'SECURITY', icon: 'siren' },
  { id: 'gas-leak-detectors', slug: 'gas-leak-detectors', name: 'Gas Leak Detectors', category: 'SECURITY', icon: 'flame' },
  { id: 'smart-parcel-lockers', slug: 'smart-parcel-lockers', name: 'Smart Parcel Lockers', category: 'GENERAL', icon: 'package' },
  { id: 'visitor-management-app', slug: 'visitor-management-app', name: 'Visitor Management App', category: 'SECURITY', icon: 'smartphone' },
  { id: 'rfid-parking-access', slug: 'rfid-parking-access', name: 'RFID Parking Access', category: 'SECURITY', icon: 'car' },
  { id: 'emergency-medical-response', slug: 'emergency-medical-response', name: 'Emergency Medical Response', category: 'SECURITY', icon: 'heart-pulse' },
  { id: 'lightning-arresters', slug: 'lightning-arresters', name: 'Lightning Arresters', category: 'SECURITY', icon: 'zap' },
  { id: 'fire-refuge-areas', slug: 'fire-refuge-areas', name: 'Fire Refuge Areas', category: 'SECURITY', icon: 'siren' },
  { id: 'smart-lighting-control', slug: 'smart-lighting-control', name: 'Smart Lighting Control', category: 'ECO', icon: 'lightbulb' },
  { id: 'digital-notice-boards', slug: 'digital-notice-boards', name: 'Digital Notice Boards', category: 'COMMUNITY', icon: 'smartphone' },
  { id: '24-7-control-room', slug: '24-7-control-room', name: '24/7 Control Room', category: 'SECURITY', icon: 'cctv' },
  { id: 'app-based-gate-pass', slug: 'app-based-gate-pass', name: 'App-Based Gate Pass', category: 'SECURITY', icon: 'smartphone' },
  { id: 'child-safe-balcony-grills', slug: 'child-safe-balcony-grills', name: 'Child-Safe Balcony Grills', category: 'SECURITY', icon: 'shield-check' },
  { id: '100-percent-dg-power-backup', slug: '100-percent-dg-power-backup', name: '100% DG Power Backup', category: 'GENERAL', icon: 'zap' },
  { id: 'rooftop-solar-panels', slug: 'rooftop-solar-panels', name: 'Rooftop Solar Panels', category: 'ECO', icon: 'sun' },
  { id: 'rainwater-harvesting', slug: 'rainwater-harvesting', name: 'Rainwater Harvesting', category: 'ECO', icon: 'droplets' },
  { id: 'sewage-treatment-plant', slug: 'sewage-treatment-plant', name: 'Sewage Treatment Plant', category: 'ECO', icon: 'recycle' },
  { id: 'organic-waste-converter', slug: 'organic-waste-converter', name: 'Organic Waste Converter', category: 'ECO', icon: 'recycle' },
  { id: 'ev-charging-stations', slug: 'ev-charging-stations', name: 'EV Charging Stations', category: 'ECO', icon: 'battery-charging' },
  { id: 'covered-car-parking', slug: 'covered-car-parking', name: 'Covered Car Parking', category: 'GENERAL', icon: 'car' },
  { id: 'visitor-parking', slug: 'visitor-parking', name: 'Visitor Parking', category: 'GENERAL', icon: 'circle-parking' },
  { id: 'co-working-space', slug: 'co-working-space', name: 'Co-Working Space', category: 'COMMUNITY', icon: 'laptop' },
  { id: 'convenience-store-and-atm', slug: 'convenience-store-and-atm', name: 'Convenience Store & ATM', category: 'GENERAL', icon: 'store' },
  { id: 'pharmacy-and-clinic', slug: 'pharmacy-and-clinic', name: 'Pharmacy & Clinic', category: 'GENERAL', icon: 'stethoscope' },
  { id: 'laundry-and-dry-cleaning', slug: 'laundry-and-dry-cleaning', name: 'Laundry & Dry Cleaning', category: 'GENERAL', icon: 'washing-machine' },
  { id: 'car-wash-bay', slug: 'car-wash-bay', name: 'Car Wash Bay', category: 'GENERAL', icon: 'car' },
  { id: 'shuttle-bus-service', slug: 'shuttle-bus-service', name: 'Shuttle Bus Service', category: 'GENERAL', icon: 'bus' },
  { id: 'high-speed-elevators', slug: 'high-speed-elevators', name: 'High-Speed Elevators', category: 'GENERAL', icon: 'arrow-up-down' },
  { id: 'service-and-stretcher-lifts', slug: 'service-and-stretcher-lifts', name: 'Service & Stretcher Lifts', category: 'GENERAL', icon: 'arrow-up-down' },
  { id: 'water-treatment-plant', slug: 'water-treatment-plant', name: 'Water Treatment Plant', category: 'ECO', icon: 'droplets' },
  { id: 'piped-gas-supply', slug: 'piped-gas-supply', name: 'Piped Gas Supply', category: 'GENERAL', icon: 'flame' },
  { id: 'driver-waiting-lounge', slug: 'driver-waiting-lounge', name: 'Driver Waiting Lounge', category: 'GENERAL', icon: 'armchair' },
  { id: 'driver-washrooms', slug: 'driver-washrooms', name: 'Driver Washrooms', category: 'GENERAL', icon: 'wrench' },
  { id: 'bicycle-racks', slug: 'bicycle-racks', name: 'Bicycle Racks', category: 'GENERAL', icon: 'bike' },
  { id: 'e-waste-collection-point', slug: 'e-waste-collection-point', name: 'E-Waste Collection Point', category: 'ECO', icon: 'recycle' },
  { id: 'greywater-recycling', slug: 'greywater-recycling', name: 'Greywater Recycling', category: 'ECO', icon: 'droplets' },
  { id: 'smart-water-meters', slug: 'smart-water-meters', name: 'Smart Water Meters', category: 'ECO', icon: 'gauge' },
  { id: 'concierge-desk', slug: 'concierge-desk', name: 'Concierge Desk', category: 'GENERAL', icon: 'concierge-bell' },
  { id: 'housekeeping-support', slug: 'housekeeping-support', name: 'Housekeeping Support', category: 'GENERAL', icon: 'concierge-bell' },
  { id: 'on-call-ambulance', slug: 'on-call-ambulance', name: 'On-Call Ambulance', category: 'SECURITY', icon: 'ambulance' },
  { id: 'grocery-drop-off-room', slug: 'grocery-drop-off-room', name: 'Grocery Drop-Off Room', category: 'GENERAL', icon: 'shopping-bag' },
  { id: 'banquet-catering-kitchen', slug: 'banquet-catering-kitchen', name: 'Banquet Catering Kitchen', category: 'CLUBHOUSE', icon: 'utensils' },
  { id: 'mail-and-courier-room', slug: 'mail-and-courier-room', name: 'Mail & Courier Room', category: 'GENERAL', icon: 'package' },
  { id: 'facility-management-office', slug: 'facility-management-office', name: 'Facility Management Office', category: 'GENERAL', icon: 'briefcase' },
  { id: 'staff-quarters-and-restrooms', slug: 'staff-quarters-and-restrooms', name: 'Staff Quarters & Restrooms', category: 'GENERAL', icon: 'bed-double' },
  { id: 'air-conditioned-lobbies', slug: 'air-conditioned-lobbies', name: 'Air-Conditioned Lobbies', category: 'GENERAL', icon: 'snowflake' },
  { id: 'zero-discharge-drainage', slug: 'zero-discharge-drainage', name: 'Zero-Discharge Drainage', category: 'ECO', icon: 'droplets' },
  { id: 'solar-street-lighting', slug: 'solar-street-lighting', name: 'Solar Street Lighting', category: 'ECO', icon: 'sun' },
] as const;

export const AUTHORITATIVE_MASTER_AMENITY_BY_SLUG: ReadonlyMap<string, MasterAmenityCatalogueItem> =
  new Map(AUTHORITATIVE_MASTER_AMENITIES.map((item) => [item.slug, item]));

export interface MergedMasterAmenityRecord {
  id: string;
  slug: string;
  canonicalSlug: string;
  name: string;
  category: CanonicalAmenityCategory;
  icon: string;
  applicablePropertyTypes: readonly string[];
}

const VERTICAL_ELEVATOR_SLUGS = new Set<string>([
  'high-speed-elevators',
  'service-and-stretcher-lifts',
  'lift-elevator',
]);

const ALL_PROPERTY_TYPES = [
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'DUPLEX',
  'PENTHOUSE',
  'PLOT',
] as const;

const VERTICAL_PROPERTY_TYPES = ['APARTMENT', 'FLAT', 'PENTHOUSE', 'DUPLEX'] as const;

export function getApplicablePropertyTypesForAmenitySlug(slug: string): readonly string[] {
  return VERTICAL_ELEVATOR_SLUGS.has(slug.toLowerCase())
    ? VERTICAL_PROPERTY_TYPES
    : ALL_PROPERTY_TYPES;
}

/**
 * Merges live database records from `amenityRepository.findAll()` with the authoritative
 * 203-item Great Homes V2 master residential amenity catalogue.
 *
 * - Preserves existing database IDs, slugs, names, and categories.
 * - Includes any additional admin-created amenities in `dbAmenities`.
 * - Never returns only 12 items.
 */
export function mergeWithAuthoritativeMasterAmenities(
  dbAmenities: ReadonlyArray<{
    id: string;
    slug: string;
    name: string;
    category?: string | null;
    icon?: string | null;
  }>
): MergedMasterAmenityRecord[] {
  const dbBySlug = new Map<
    string,
    { id: string; slug: string; name: string; category?: string | null; icon?: string | null }
  >();
  for (const dbItem of dbAmenities) {
    if (dbItem?.slug) {
      dbBySlug.set(dbItem.slug.toLowerCase(), dbItem);
    }
  }

  const consumedDbSlugs = new Set<string>();
  const merged: MergedMasterAmenityRecord[] = [];

  for (const canonical of AUTHORITATIVE_MASTER_AMENITIES) {
    const equivalentSlugs = getEquivalentAmenitySlugs(canonical.slug);
    let dbMatch:
      | { id: string; slug: string; name: string; category?: string | null; icon?: string | null }
      | undefined = dbBySlug.get(canonical.slug.toLowerCase());

    if (!dbMatch) {
      for (const candidateSlug of equivalentSlugs) {
        const hit = dbBySlug.get(candidateSlug.toLowerCase());
        if (hit && !consumedDbSlugs.has(hit.slug.toLowerCase())) {
          dbMatch = hit;
          break;
        }
      }
    }

    if (dbMatch) {
      consumedDbSlugs.add(dbMatch.slug.toLowerCase());
    }

    const effectiveSlug = dbMatch?.slug || canonical.slug;
    merged.push({
      id: dbMatch?.id || canonical.id,
      slug: effectiveSlug,
      canonicalSlug: canonical.slug,
      name: dbMatch?.name || canonical.name,
      category: normalizeAmenityCategory(dbMatch?.category || canonical.category, canonical.category),
      icon: dbMatch?.icon || canonical.icon,
      applicablePropertyTypes: getApplicablePropertyTypesForAmenitySlug(canonical.slug),
    });
  }

  // Append any additional custom admin-created master amenities from dbAmenities
  for (const dbItem of dbAmenities) {
    if (!dbItem?.slug) continue;
    const slugLower = dbItem.slug.toLowerCase();
    if (consumedDbSlugs.has(slugLower)) continue;
    consumedDbSlugs.add(slugLower);
    merged.push({
      id: dbItem.id,
      slug: dbItem.slug,
      canonicalSlug: dbItem.slug,
      name: dbItem.name,
      category: normalizeAmenityCategory(dbItem.category, 'GENERAL'),
      icon: dbItem.icon || 'check-circle-2',
      applicablePropertyTypes: getApplicablePropertyTypesForAmenitySlug(dbItem.slug),
    });
  }

  return merged;
}

export function getMasterAmenityCategoriesSummary(
  items: ReadonlyArray<{ category: string }>
): Array<{ code: CanonicalAmenityCategory; label: string; count: number }> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const cat = normalizeAmenityCategory(item.category, 'GENERAL');
    counts[cat] = (counts[cat] ?? 0) + 1;
  }
  return CANONICAL_AMENITY_CATEGORIES.map((code) => ({
    code,
    label: CANONICAL_AMENITY_CATEGORY_LABELS[code],
    count: counts[code] ?? 0,
  }));
}
