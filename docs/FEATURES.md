# Life simulation features

Everything a full life simulation does, what each part would mean on this square, and where it stands here. [ROADMAP.md](../ROADMAP.md) says in what order it gets built, and [TODO.md](../TODO.md) lists the next concrete tasks.

| Mark | Meaning |
|---|---|
| ✅ | In the city now |
| 🟡 | Partly there |
| 🔜 | Next |
| 📋 | Later |
| 💡 | An idea: it needs a bigger world, or may not fit |

Two rules apply to everything below. Money only moves through `pay()`, so a feature can change what a resident *wants* to do, never a price or a payment. And the simulation in `shared/` stays seeded and free of DOM, Node and chain code, so every feature runs the same in the browser, on the world server and in the MCP server.

## 1. Needs

| | Feature | What it does |
|---|---|---|
| ✅ | Hunger, energy, fun, social, style | Five needs fall over time and are refilled by stalls, rest and company |
| ✅ | Personality changes needs | An outgoing resident gets lonely faster; a night owl tires slower |
| ✅ | Low needs cause feelings | Hungry, tired, bored and lonely show up as moods with a cause |
| ✅ | Breaking point | When energy or food runs out a resident drops everything: sleeps on a bench, or leaves the line waiting to go and eat |
| 📋 | Hygiene | Falls with work and dancing; a wash or a change of clothes restores it |
| 📋 | Comfort | Standing for hours wears people down; good seats help more than poor ones |
| 📋 | Toilet | A trip off the square, and an embarrassing moment when left too long |
| 📋 | Surroundings | Nearby flowers, light, music, rain and litter lift or lower moods |
| 📋 | Temperature | Cold nights push people toward the fire and hot drinks |
| 💡 | Purpose, safety, privacy | Slower, deeper needs that matter over weeks instead of hours |

## 2. Moods and feelings

| | Feature | What it does |
|---|---|---|
| ✅ | Emotions | Fourteen moods, from inspired and playful to tense and embarrassed |
| ✅ | Feelings with causes and timers | "A perfect espresso from Mara, 3h", "Waited at the Bakery Table for nothing, 2h" |
| ✅ | Mood decides behaviour | A bored resident heads for the music; a tired one for coffee or a bench; a focused one keeps working |
| ✅ | Mood marker | A coloured dot by the name tag and a face on each resident's card |
| ✅ | Mood reaches conversations | The conversation writer is told how each person feels and why |
| ✅ | Moody walks and poses | Tired people trudge and slump, confident ones stand tall, tense ones fidget |
| 🔜 | Strong emotions | A mood can deepen (tense, then furious) and unlock its own actions |
| 📋 | Emotional auras | A DJ set or a grumpy neighbour colours everyone close by |
| 📋 | Sentiments | Lasting feelings about one person after a big event: grateful, hurt, proud |
| 📋 | Fears | Being ignored, going broke or dark corners; facing one removes it |
| 📋 | Breakdown and recovery | Too many bad nights in a row lead to burnout, and friends can help |

## 3. Who people are

| | Feature | What it does |
|---|---|---|
| ✅ | Traits | Three each from sixteen, such as foodie, blunt, dreamy and perfectionist |
| ✅ | Backstory and voice | Each resident speaks in character |
| 🔜 | Likes and dislikes | Favourite drink, music, colour and people; gifts land better when they match |
| 📋 | Earned traits | Reaching a big goal or living a certain way adds one |
| 📋 | Quirks and habits | Hums while working, always checks their hair, never sits with their back to the street |
| 📋 | Lifestyles | Weeks of coffee, late nights or dancing change what a resident needs |
| 📋 | Reputation and character values | Known as generous, unreliable, funny or difficult |
| 📋 | Compatibility | Some personalities click and some grate. Shared traits already help friendships a little |
| 📋 | Self-discovery | Acting against a trait for long enough can change it |

## 4. Making and changing people

| | Feature | What it does |
|---|---|---|
| ✅ | Play as your own avatar | Any three.ws avatar or a GLB link |
| ✅ | Clothes, hair and height per person | Residents and visitors are recoloured from three bodies |
| 🔜 | Resident creator | Name, look, traits, trade and goal for a new resident, saved in the browser |
| 📋 | More bodies and outfits | Everyday, work, party, cold-weather and formal sets |
| 📋 | Change clothes | Outfits by weather and occasion |
| 📋 | Hair, beards, make-up, tattoos, glasses, jewellery | Finer looks, done at the barber or a new stall |
| 📋 | Walk styles and voices | A chosen gait, and a chosen speaking voice |
| 📋 | Randomise | One button for a plausible new person |
| 📋 | Story-led creation | A few questions about a person suggest their traits and skills |
| 📋 | Gallery | Share residents and stalls as links |

## 5. Getting along

| | Feature | What it does |
|---|---|---|
| ✅ | Friendship between every pair | From rivals to best friends, moved by talks, gifts, tips and treats |
| ✅ | Conversations | Two people stop, talk about their evening and remember it |
| ✅ | Gossip | News spreads and turns up in later conversations |
| ✅ | Gifts, treats and tips | Flowers for a friend, a round for someone broke, a tip for the busker |
| ✅ | You and the residents | They remember you, and like you or don't |
| 🔜 | Choose how to talk | Joke, compliment, ask, argue, apologise or tell a story, each with odds that depend on mood and charisma |
| 🔜 | Group conversations | Three or more around the fire, with people joining and drifting off |
| ✅ | Friendship fades | Ties weaken when people never cross paths, and they miss each other |
| 📋 | First impressions | The first minute sets the tone |
| 📋 | Romance, for adults | Crushes, dates, partners, jealousy and break-ups, kept gentle |
| 📋 | Attraction and turn-offs | What draws each person in or puts them off |
| 📋 | Arguments, feuds and making up | A falling out that friends take sides in |
| 📋 | Pranks and mischief | Salt in the sugar, a rearranged chessboard |
| 📋 | Promises and favours | "Cover my stall for an hour": kept or broken |
| 📋 | Clubs and crews | Groups with a meeting time, rules, a hangout and perks |
| 📋 | Phones | Calls, messages and invitations across the square |
| 📋 | Social feed | Residents post about their night and follow each other |
| 📋 | Relationship panel | A map of who likes whom |

## 6. Family and stages of life

| | Feature | What it does |
|---|---|---|
| 📋 | Ageing | Young adult, adult and elder, with birthdays. Off by default |
| 📋 | Households | People who share a home, money and chores |
| 📋 | Family ties | Parents, siblings and cousins, starting with the family residents already mention |
| 📋 | Weddings and anniversaries | A party on the square with guests, vows and Lena's flowers |
| 📋 | Separation | Splitting a household, with feelings that last |
| 💡 | Babies, children and teenagers | Growing up, school, milestones and family time. Needs homes and new bodies |
| 💡 | Adoption and fostering | Another way to grow a household |
| 💡 | Family tree | Generations, heirlooms and inherited traits |
| 💡 | Growing old, dying and being remembered | Wills, farewells, a bench with someone's name on it |
| 💡 | Midlife turns | A sudden wish to change everything |

## 7. Wants, goals and progress

| | Feature | What it does |
|---|---|---|
| ✅ | Wants | Up to three small wishes, shaped by traits, needs and friendships |
| ✅ | Wants steer choices | Someone who wants to catch up with Kofi walks over to him |
| ✅ | Big goals | One each with steps, such as Mara's real café, then a new one |
| ✅ | Your daily errands | Five goals a day in play mode |
| 🔜 | Help a want along | Pick a resident's wish as your own errand and share the reward |
| 📋 | Reward points and perks | Fulfilled wants buy lasting upgrades, like a smaller appetite |
| 📋 | Choose a goal | Change what someone is working toward |
| 📋 | Milestones | Firsts worth keeping: first sale, first friend, first best friend |
| 📋 | Bucket list | Things to do before leaving the square |
| 📋 | Challenges | Rule sets such as "no coffee for a week" or "start with nothing" |
| 📋 | Achievements | For the player, kept in the browser |

## 8. Skills and hobbies

| | Feature | What it does |
|---|---|---|
| ✅ | Ten skills, levels 0 to 10 | One for each trade, plus charisma and dancing |
| ✅ | Learning by doing | Serving, playing, dancing and talking all count; a good mood learns faster |
| ✅ | Better skill, better service | A level 10 barista's espresso does more for you, at the same price |
| 🔜 | New menu items by level | Better drinks, breads and bouquets, at prices the operator sets |
| 🔜 | Learn from each other | Residents teach what they know on quiet evenings |
| 📋 | Cooking and mixology | Recipes with ingredients, quality and the odd disaster |
| 📋 | Painting, photography, pottery, writing | Works that can be shown, given or sold |
| 📋 | Instruments and singing | Ukulele first, then duets and bands |
| 📋 | Gardening | Planters that need water and give Lena and Ines their stock |
| 📋 | Fishing, foraging and collecting | Finds around the fountain and the trees, and sets to finish |
| 📋 | Fitness | Stronger, less tired, better balance |
| 📋 | Repair and tinkering | Fix the cart, improve the boombox |
| 📋 | Research, logic and programming | Better chess, better tools |
| 📋 | Knitting, flower arranging, candles, baking for others | Slow crafts for long evenings |
| 📋 | Comedy and storytelling | An open mic by the fire |
| 📋 | Books and classes | Other ways to learn |

## 9. Work and money

| | Feature | What it does |
|---|---|---|
| ✅ | Everyone runs a business | Eight stalls, lines of customers and real x402 payment flows |
| ✅ | Money pressure | Short of USDs, a resident works more |
| ✅ | Yield | USDs balances grow while they wait (live mode) |
| ✅ | Long shifts wear thin | The longer someone has worked, the better a break looks |
| 🔜 | Opening hours and shifts | Each stall has a schedule, and the square has quiet and busy times |
| 🔜 | Business panel | Today's takings, best seller, customers lost to the line |
| 📋 | Reviews and star ratings | Customers judge price, wait and quality |
| 📋 | Stock and suppliers | Beans, flour and flowers run out and have to be bought |
| 📋 | Hire help | A resident or visitor staffs a second counter for a wage |
| 📋 | Careers and promotions | Jobs beyond the stalls: gardener, night guard, reporter, musician, paramedic |
| 📋 | Go to work with them | Play someone's shift yourself |
| 📋 | Freelance gigs | One-off jobs from a board |
| 📋 | Rent, bills and taxes | Regular costs, with consequences |
| 📋 | Stall upgrades and perks | A second grinder, a nicer sign, faster service |
| 📋 | Auctions and second-hand market | Finds and crafts change hands |
| 📋 | Loans, savings and giving | Between friends, and to a common pot |
| 📋 | Retirement | A pension, and a successor at the stall |
| 💡 | Crime | A pickpocket, and a square that looks out for itself |

## 10. Time, weather and seasons

| | Feature | What it does |
|---|---|---|
| ✅ | A running clock | One hour passes every 150 seconds |
| ✅ | Pause and speed | Stop time, or run it at two or four times the speed (offline simulation) |
| 🔜 | Day and night | Light follows the clock, from dusk to morning |
| 🔜 | Sleep | Residents go home when tired and come back rested |
| 📋 | Weather | Rain, fog, wind, snow and warm nights, with umbrellas and puddles |
| 📋 | Seasons | Different light, stock, clothes and crowds |
| 📋 | Calendar | Weekdays, weekends, birthdays and plans |
| 📋 | Holidays and traditions | Invented by the residents, with gifts, food and moods |
| 📋 | Festivals | A flea market, food night, music night or light show takes over the square |
| 💡 | Extreme weather | Heatwaves and storms that close the stalls |

## 11. Places

| | Feature | What it does |
|---|---|---|
| ✅ | A real square | Hansaplatz in Hamburg, with stalls, benches and a fire pit |
| 🔜 | Build mode | Move stalls, benches, lamps and plants, and save the layout |
| 📋 | Homes | A door on the square for each resident, then rooms behind it |
| 📋 | Object quality | A better bench rests you faster |
| 📋 | Things that break, get dirty and get fixed | Litter, spills, a broken boombox, and who cleans up |
| 📋 | More places to go | The fountain, the side streets, a café interior, a rooftop |
| 📋 | Venue types | Bar, library, gym, park and gallery, each with its own rules and crowd |
| 📋 | Neighbourhood projects | Residents vote on what the square gets next |
| 📋 | Cleaner or dirtier air | Choices add up to a greener or greyer square |
| 📋 | Apartments and landlords | Neighbours through thin walls, leases and shared space |
| 📋 | Day trips and holidays | The harbour, the beach, the mountains, and souvenirs to bring back |
| 📋 | Layout sharing | A link to your square |
| 💡 | Several squares | Travel between worlds run by different people |
| 💡 | Farms, ranches and resorts | Land to run outside the city |

## 12. Food, drink and things

| | Feature | What it does |
|---|---|---|
| ✅ | Buy and consume | Espresso, croissant, fruit cup and more |
| 🔜 | Carry it | Cups, bread and flowers in people's hands |
| 🔜 | Pockets | Each person has things: gifts received, finds, crafts |
| 📋 | Quality, freshness and leftovers | Yesterday's bread is cheaper and less loved |
| 📋 | Eat together | A shared table lifts everyone |
| 📋 | Diets and allergies | Not everyone can have the croissant |
| 📋 | Moodlet food and drink | A drink that sharpens, a cake that comforts |
| 📋 | Games and toys | Cards, darts, football, kites |

## 13. Events and parties

| | Feature | What it does |
|---|---|---|
| ✅ | Nightlife | Lights, a DJ set, dancing and a busker |
| 🔜 | Throw a party | Pick a time, guests and a host; a score at the end depends on how it went |
| 📋 | Birthdays, weddings, dinners, dates | Event types with their own goals |
| 📋 | Contests | Chess tournament, dance-off, bake-off and song battle, with a board of winners |
| 📋 | Live shows | Auditions, gigs and a growing audience |
| 📋 | Fame | Fans, photographers, perks and the price of being known |
| 📋 | Surprises | A power cut, a lost dog, a famous visitor, a street parade |
| 📋 | Choice cards | Small dilemmas with two or three answers and consequences |

## 14. Animals

| | Feature | What it does |
|---|---|---|
| 📋 | Pigeons | They gather, scatter and steal crumbs |
| 📋 | Cats and dogs | Strays to befriend, then pets with needs, traits and tricks |
| 📋 | Vet, grooming and training | Care and skills for pets |
| 💡 | Horses, chickens, bees and small pets | For worlds with more space |

## 15. Health

| | Feature | What it does |
|---|---|---|
| 📋 | Colds and headaches | Caught in the rain or from a customer, cured with rest and tea |
| 📋 | Fitness and body changes | Slow effects of food and movement |
| 📋 | Accidents and first aid | A burnt hand at the fire pit |
| 📋 | Wellness | Stretching, massage, meditation and a sauna |

## 16. Learning

| | Feature | What it does |
|---|---|---|
| 📋 | Courses and degrees | Evening classes that open new work |
| 📋 | Homework, exams and grades | For student visitors |
| 📋 | Mentors | Elders pass on their trade |

## 17. Playing

| | Feature | What it does |
|---|---|---|
| ✅ | Watch | Follow anyone and read their thoughts, feelings, wants and goals |
| ✅ | Walk the square yourself | Third person, first person or free camera |
| ✅ | Give orders | Click someone, or type "Mara, follow me" |
| ✅ | People act on their own | Autonomy, always on |
| ✅ | Carry on where you left off | Moods, skills, friendships and balances are kept in your browser, with Start over |
| ✅ | Photos and shareable conversations | A photo button, and links to what people said |
| 🔜 | Orders in a queue | Line up several things for someone to do, and cancel any of them |
| 🔜 | Story log | Each resident's life so far, as a timeline |
| 🔜 | Autonomy levels | How much people decide for themselves |
| 📋 | Play as a resident | Switch into anyone's shoes |
| 📋 | Several saves | Different squares side by side, with export and import |
| 📋 | Neighbourhood stories | People you are not watching still change: new friends, new goals, new trades |
| 📋 | Tutorial | The first five minutes, guided |
| 📋 | Scenarios | A set start with a goal and an ending |
| 📋 | Cheats and sandbox | Set needs, skills, money and weather |
| 📋 | Video capture | Record a clip with camera paths |
| 📋 | Mods and custom content | New stalls, people, traits and wants from data files |
| 📋 | Gamepad and touch | Full control without a keyboard. Touch movement works today |
| 💡 | Several players in one square | Live together on a world server |

## 18. Passers-by and the neighbourhood

| | Feature | What it does |
|---|---|---|
| ✅ | Visitors | They walk in, shop, chat and leave |
| 🔜 | Regulars | Some visitors come back, with a name, a favourite stall and a memory |
| 📋 | Moving in and out | A visitor settles down; a resident moves on |
| 📋 | Service people | A cleaner, a courier, a police officer, a street sweeper |
| 📋 | Welcome | Neighbours greet a newcomer with something to eat |
| 📋 | Local politics | Campaigns, rules for the square and a vote |

## 19. The fantastical

| | Feature | What it does |
|---|---|---|
| 💡 | Ghosts of the square | Former residents, still fond of the place |
| 💡 | Fortune teller | Cards that hint at the next event |
| 💡 | Vampires, witches, werewolves, merfolk, fairies, aliens and robots | Other kinds of people, each with their own needs |
| 💡 | Secret places | A door that is only there at three in the morning |
| 💡 | Potions, curses and wishes | Short, strange effects |
| 💡 | Time travel | Visit the square a hundred years earlier or later |

## Only here

What this city has that other life simulations don't:

- Residents pay each other with [x402](https://www.x402.org) over HTTP, and in live mode the money is real and the receipts are on chain.
- What people say is written as it happens, from what really happened to them.
- Other AI agents can look in, simulate a night and talk to residents through the MCP server.
- The whole life runs from one seed, so a night can be replayed exactly.
