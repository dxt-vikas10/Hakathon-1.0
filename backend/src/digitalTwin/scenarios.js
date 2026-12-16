export class ScenarioSchedule {

    constructor(stations, disruptions = []) {

        if (!Array.isArray(disruptions)) {
            throw new Error("Invalid disruptions");
        }

        this.stations = stations;

        this.initialStatus = new Map(
            Array.from(
                stations,
                ([id, unit]) => [
                    id,
                    unit.station.online
                ]
            )
        );

        this.disruptions = disruptions.map(
            disruption => {

                if (
                    !disruption ||
                    ![
                        "station-outage",
                        "power-outage",
                        "demand-surge"
                    ].includes(disruption.type) ||
                    !stations.has(disruption.stationId)
                ) {
                    throw new Error("Invalid disruption");
                }

                const {
                    startMinute,
                    endMinute
                } = disruption;

                if (
                    !Number.isSafeInteger(startMinute) ||
                    !Number.isSafeInteger(endMinute) ||
                    startMinute < 0 ||
                    endMinute <= startMinute ||
                    endMinute > 1440
                ) {
                    throw new Error(
                        "Invalid disruption duration"
                    );
                }

                if (
                    disruption.type === "demand-surge" &&
                    (
                        !Number.isFinite(disruption.factor) ||
                        disruption.factor < 1 ||
                        disruption.factor > 5
                    )
                ) {
                    throw new Error(
                        "Invalid demand multiplier"
                    );
                }

                return { ...disruption };
            }
        );
    }


    // Identify currently active disruptions

    getActive(stationId, minute, type) {

        return this.disruptions.filter(d =>

            d.stationId === stationId &&
            d.type === type &&
            minute >= d.startMinute &&
            minute < d.endMinute

        );
    }


    // Apply station availability at this minute

    apply(minute) {

        for (const [id, unit] of this.stations) {

            const outages = this.getActive(
                id,
                minute,
                "station-outage"
            );

            unit.station.setOnline(

                this.initialStatus.get(id) &&
                outages.length === 0

            );
        }
    }


    // Check virtual charging power availability

    hasPower(stationId, minute) {

        return this.getActive(
            stationId,
            minute,
            "power-outage"
        ).length === 0;
    }


    // Adjust demand predictions for surge scenarios

    adjustForecast(forecast, startMinute = 0) {

        if (
            !forecast ||
            !Array.isArray(forecast.points) ||
            !Number.isSafeInteger(
                forecast.interval_minutes
            ) ||
            forecast.interval_minutes <= 0 ||
            !Number.isSafeInteger(startMinute) ||
            startMinute < 0
        ) {
            throw new Error("Invalid forecast");
        }

        const interval = forecast.interval_minutes;

        const points = forecast.points.map(
            (point, index) => {

                const start =
                    startMinute + index * interval;

                const end = start + interval;

                let multiplier = 1;

                for (const disruption of this.disruptions) {

                    if (
                        disruption.type !== "demand-surge" ||
                        disruption.stationId !==
                            forecast.station_id
                    ) {
                        continue;
                    }

                    const overlaps =
                        start < disruption.endMinute &&
                        end > disruption.startMinute;

                    if (!overlaps) {
                        continue;
                    }

                    // Surges must cover complete
                    // prediction intervals.

                    if (
                        disruption.startMinute > start ||
                        disruption.endMinute < end
                    ) {
                        throw new Error(
                            "Demand surge must align with forecast intervals"
                        );
                    }

                    multiplier *= disruption.factor;
                }

                const predictedDemand =
                    point.predicted_demand * multiplier;

                if (
                    !Number.isFinite(point.predicted_demand) ||
                    point.predicted_demand < 0 ||
                    !Number.isFinite(predictedDemand) ||
                    predictedDemand > 100
                ) {
                    throw new Error(
                        "Invalid adjusted demand"
                    );
                }

                return {
                    ...point,
                    predicted_demand: predictedDemand
                };
            }
        );

        return {
            ...forecast,
            points,
            total_predicted_demand:
                points.reduce(
                    (total, point) =>
                        total + point.predicted_demand,
                    0
                )
        };
    }


    getState() {

        return this.disruptions.map(
            disruption => ({ ...disruption })
        );
    }
}